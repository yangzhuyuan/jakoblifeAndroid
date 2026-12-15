"""Build the standalone medication notification AAR; no other plugin is changed."""
import argparse
import io
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['android-jar', 'uni-jar', 'fastjson-jar', 'javac']:
        parser.add_argument('--' + name, type=Path, required=True)
    parser.add_argument('--locale-only', action='store_true',
                        help='Replace only notification text and its two call sites; preserve all other AAR entries')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    plugin = root / 'nativeplugins/Jakob-MedicationReminder'
    target = plugin / 'android/jakob-medication-reminder.aar'
    before = target.read_bytes() if args.locale_only else None
    with tempfile.TemporaryDirectory(prefix='medication-build-', dir=root / '.tmp') as temporary:
        work = Path(temporary)
        classes = work / 'classes'
        classes.mkdir()
        classpath = os.pathsep.join(map(str, [args.android_jar, args.uni_jar, args.fastjson_jar]))
        sources = list((plugin / 'src/android').rglob('*.java'))
        subprocess.run([str(args.javac), '--release', '8', '-encoding', 'UTF-8', '-cp', classpath,
                        '-d', str(classes), *map(str, sources)], check=True)
        test_names = ['WeeklyScheduleTest', 'ReminderSoundPolicyTest', 'MedicationFollowupPolicyTest', 'ReminderTextTest']
        for name in test_names:
            subprocess.run([str(args.javac), '--release', '8', '-encoding', 'UTF-8', '-cp', str(classes),
                            '-d', str(classes), str(root / ('tests/native/' + name + '.java'))], check=True)
            subprocess.run([str(args.javac.with_name('java.exe')), '-ea', '-cp', str(classes),
                            'com.jakob.medication.' + name], check=True)
        jar = io.BytesIO()
        localized_classes = {'com/jakob/medication/ReminderText.class',
                             'com/jakob/medication/MedicationScheduler.class',
                             'com/jakob/medication/HealthReminderEngine.class'}
        with ZipFile(jar, 'w', ZIP_DEFLATED) as archive:
            if args.locale_only:
                with ZipFile(io.BytesIO(before)) as old_aar, ZipFile(io.BytesIO(old_aar.read('classes.jar'))) as old_jar:
                    for info in old_jar.infolist():
                        if info.filename not in localized_classes:
                            archive.writestr(info, old_jar.read(info.filename))
            for file in classes.rglob('*.class'):
                if any(file.name.startswith(name) for name in test_names): continue
                name = file.relative_to(classes).as_posix()
                if args.locale_only and name not in localized_classes: continue
                archive.writestr(name, file.read_bytes())
        if args.locale_only:
            with ZipFile(io.BytesIO(before)) as old_aar, ZipFile(io.BytesIO(old_aar.read('classes.jar'))) as old_jar, ZipFile(jar) as new_jar:
                assert all(old_jar.read(name) == new_jar.read(name) for name in old_jar.namelist() if name not in localized_classes)
                assert localized_classes.issubset(set(new_jar.namelist()))
            if target.read_bytes() != before:
                raise RuntimeError('Plugin changed during compilation; rebuilt output was not installed')
        target.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(target, 'w', ZIP_DEFLATED) as archive:
            if args.locale_only:
                with ZipFile(io.BytesIO(before)) as old_aar:
                    for info in old_aar.infolist():
                        archive.writestr(info, jar.getvalue() if info.filename == 'classes.jar' else old_aar.read(info.filename))
            else:
                archive.writestr('classes.jar', jar.getvalue())
                archive.writestr('AndroidManifest.xml', (plugin / 'src/AndroidManifest.xml').read_bytes())
                archive.writestr('R.txt', '')
                archive.writestr('proguard.txt', '-keep class com.jakob.medication.** { *; }\n')
        print('Built:', target)

if __name__ == '__main__':
    main()
