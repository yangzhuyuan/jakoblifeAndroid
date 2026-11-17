"""Rebuild live preview and its locale bridge, preserving other classes and the reader SDK."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def patched_class(name, recognition_only=False):
    prefix = 'com/jakob/bpreader/live/'
    if recognition_only:
        return name in (prefix + 'LiveScanActivity.class', prefix + 'LiveScanConsensus.class') or (
            name.startswith(prefix + 'LiveScanActivity$') and name.endswith('.class'))
    return name in ('com/jakob/bpreader/JakobBPModule.class', prefix + 'LiveScanActivity.class',
                    prefix + 'PreviewTransform.class', prefix + 'LiveScanText.class',
                    prefix + 'LiveScanConsensus.class') or (
        name.startswith(prefix + 'LiveScanActivity$') and name.endswith('.class'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--android-jar', type=Path, required=True)
    parser.add_argument('--javac', type=Path, required=True)
    parser.add_argument('--uni-jar', type=Path, required=True)
    parser.add_argument('--fastjson-jar', type=Path, required=True)
    parser.add_argument('--recognition-only', action='store_true',
                        help='Rebuild only live recognition; preserve the module bridge, preview and locale classes byte-for-byte')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    plugin = root / 'nativeplugins/Jakob-BPReader'
    target = plugin / 'android/jakob-bp-plugin.aar'
    reader = plugin / 'android/bp-native-reader-1.1.0.aar'
    before = target.read_bytes()
    original_hash = sha256(before)
    sources = plugin / 'src/android/com/jakob/bpreader/live'
    work_root = root / '.tmp'
    work_root.mkdir(exist_ok=True)

    with tempfile.TemporaryDirectory(prefix='bp-live-preview-', dir=work_root) as temporary:
        work = Path(temporary)
        with ZipFile(io.BytesIO(before)) as aar:
            entries = [(info, aar.read(info.filename)) for info in aar.infolist()]
            manifest = ET.fromstring(aar.read('AndroidManifest.xml'))
            android_name = '{http://schemas.android.com/apk/res/android}name'
            activity = next(item for item in manifest.findall('application/activity')
                            if item.get(android_name) == 'com.jakob.bpreader.live.LiveScanActivity')
            assert activity.get('{http://schemas.android.com/apk/res/android}screenOrientation') == 'portrait'
            original_jar = aar.read('classes.jar')
        (work / 'bridge.jar').write_bytes(original_jar)
        with ZipFile(reader) as aar:
            (work / 'reader.jar').write_bytes(aar.read('classes.jar'))
        classes = work / 'classes'
        classes.mkdir()
        classpath = os.pathsep.join(map(str, [args.android_jar, args.uni_jar, args.fastjson_jar,
                                             work / 'bridge.jar', work / 'reader.jar']))
        compile_sources = [sources / 'LiveScanActivity.java', sources / 'LiveScanConsensus.java']
        if not args.recognition_only:
            compile_sources += [sources / 'PreviewTransform.java', sources / 'LiveScanText.java',
                                sources.parent / 'JakobBPModule.java']
        subprocess.run([str(args.javac), '--release', '8', '-encoding', 'UTF-8', '-cp', classpath,
                        '-d', str(classes), *map(str, compile_sources)], check=True)

        replacements = {str(item.relative_to(classes)).replace('\\', '/'): item.read_bytes()
                        for item in classes.rglob('*.class')}
        should_patch = lambda name: patched_class(name, args.recognition_only)
        assert replacements and all(should_patch(name) for name in replacements)
        test_classes = work / 'test-classes'
        test_classes.mkdir()
        test_names = ['LiveScanConsensusTest']
        if not args.recognition_only:
            test_names += ['PreviewTransformTest', 'LiveScanTextTest']
        test_classpath = os.pathsep.join(map(str, [classes, work / 'bridge.jar', args.android_jar]))
        subprocess.run([str(args.javac), '--release', '8', '-encoding', 'UTF-8', '-cp', test_classpath,
                        '-d', str(test_classes),
                        *[str(root / ('tests/native/' + name + '.java')) for name in test_names]], check=True)
        java = args.javac.with_name('java.exe' if os.name == 'nt' else 'java')
        for name in test_names:
            subprocess.run([str(java), '-ea', '-cp', test_classpath + os.pathsep + str(test_classes),
                            'com.jakob.bpreader.live.' + name], check=True)

        new_jar = io.BytesIO()
        with ZipFile(io.BytesIO(original_jar)) as old, ZipFile(new_jar, 'w') as out:
            for info in old.infolist():
                if not should_patch(info.filename):
                    out.writestr(info, old.read(info.filename))
            for name, data in sorted(replacements.items()):
                out.writestr(name, data)
        with ZipFile(io.BytesIO(original_jar)) as old, ZipFile(new_jar) as new:
            preserved = [name for name in old.namelist() if not should_patch(name)]
            assert all(old.read(name) == new.read(name) for name in preserved)

        rebuilt = work / 'jakob-bp-plugin.aar'
        with ZipFile(rebuilt, 'w') as out:
            for info, data in entries:
                out.writestr(info, new_jar.getvalue() if info.filename == 'classes.jar' else data)
        with ZipFile(rebuilt) as out:
            assert out.testzip() is None
            assert all(out.read(info.filename) == data for info, data in entries if info.filename != 'classes.jar')

        backup = root / '.backups/bp-live-preview' / original_hash / target.name
        backup.parent.mkdir(parents=True, exist_ok=True)
        if not backup.exists():
            backup.write_bytes(before)
        # Do not overwrite a plugin another process replaced while compilation was running.
        if sha256(target.read_bytes()) != original_hash:
            raise RuntimeError('Plugin changed during compilation; rebuilt output was not installed')
        rebuilt.replace(target)
        report = {
            'beforeSha256': original_hash,
            'afterSha256': sha256(target.read_bytes()),
            'replacedClasses': sorted(replacements),
            'otherClassesUnchanged': True,
            'aarManifestAndResourcesUnchanged': True,
            'readerSdkSha256': sha256(reader.read_bytes()),
            'recognitionConsensusChecksPassed': True,
            'recognitionOnly': args.recognition_only,
            'uniCompileDependencySha256': sha256(args.uni_jar.read_bytes()),
            'fastjsonCompileDependencySha256': sha256(args.fastjson_jar.read_bytes()),
            'deviceTested': False,
        }
        if not args.recognition_only:
            report.update(transformCasesPassed=64, liveLocaleChecksPassed=True)
        (plugin / 'live-preview-build.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
        print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
