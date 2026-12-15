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
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    plugin = root / 'nativeplugins/Jakob-MedicationReminder'
    with tempfile.TemporaryDirectory(prefix='medication-build-', dir=root / '.tmp') as temporary:
        work = Path(temporary)
        classes = work / 'classes'
        classes.mkdir()
        classpath = os.pathsep.join(map(str, [args.android_jar, args.uni_jar, args.fastjson_jar]))
        sources = list((plugin / 'src/android').rglob('*.java'))
        subprocess.run([str(args.javac), '--release', '8', '-encoding', 'UTF-8', '-cp', classpath,
                        '-d', str(classes), *map(str, sources)], check=True)
        test_names = ['WeeklyScheduleTest', 'ReminderSoundPolicyTest', 'MedicationFollowupPolicyTest']
        for name in test_names:
            subprocess.run([str(args.javac), '--release', '8', '-encoding', 'UTF-8', '-cp', str(classes),
                            '-d', str(classes), str(root / ('tests/native/' + name + '.java'))], check=True)
            subprocess.run([str(args.javac.with_name('java.exe')), '-ea', '-cp', str(classes),
                            'com.jakob.medication.' + name], check=True)
        jar = io.BytesIO()
        with ZipFile(jar, 'w', ZIP_DEFLATED) as archive:
            for file in classes.rglob('*.class'):
                if any(file.name.startswith(name) for name in test_names): continue
                archive.writestr(file.relative_to(classes).as_posix(), file.read_bytes())
        target = plugin / 'android/jakob-medication-reminder.aar'
        target.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(target, 'w', ZIP_DEFLATED) as archive:
            archive.writestr('classes.jar', jar.getvalue())
            archive.writestr('AndroidManifest.xml', (plugin / 'src/AndroidManifest.xml').read_bytes())
            archive.writestr('R.txt', '')
            archive.writestr('proguard.txt', '-keep class com.jakob.medication.** { *; }\n')
        print('Built:', target)

if __name__ == '__main__':
    main()
