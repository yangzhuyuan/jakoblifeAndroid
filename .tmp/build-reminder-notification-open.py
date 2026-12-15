import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
work = root / '.tmp/reminder-notification-open-build'
work.mkdir(exist_ok=True)
target = root / 'nativeplugins/Jakob-MedicationReminder/android/jakob-medication-reminder.aar'
before = target.read_bytes()
backup = root / '.tmp/reminder-notification-open-20261127-before' / target.relative_to(root)
assert before == backup.read_bytes(), 'AAR changed since the task backup'
jdk = Path('C:/Program Files/java/jdk-11.0.24/bin')
android = Path('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uts-development-android/static/android.jar')
names = ['MedicationScheduler', 'MedicationFollowupOpenActivity']
with ZipFile(io.BytesIO(before)) as aar:
    (work / 'before.jar').write_bytes(aar.read('classes.jar'))
classes = work / 'classes'
classes.mkdir(exist_ok=True)
sources = root / 'nativeplugins/Jakob-MedicationReminder/src/android/com/jakob/medication'
subprocess.run([str(jdk / 'javac.exe'), '--release', '8', '-encoding', 'UTF-8', '-implicit:none',
                '-cp', os.pathsep.join(map(str, [android, work / 'before.jar'])),
                '-d', str(classes), *[str(sources / (name + '.java')) for name in names]], check=True)
replacements = {f'com/jakob/medication/{name}.class': (classes / f'com/jakob/medication/{name}.class').read_bytes() for name in names}
jar_bytes = io.BytesIO()
with ZipFile(work / 'before.jar') as old, ZipFile(jar_bytes, 'w', ZIP_DEFLATED) as new:
    assert set(replacements).issubset(old.namelist())
    for info in old.infolist():
        new.writestr(info, replacements.get(info.filename, old.read(info.filename)))
candidate = work / 'candidate.jar'
candidate.write_bytes(jar_bytes.getvalue())
with ZipFile(work / 'before.jar') as old, ZipFile(candidate) as new:
    assert old.namelist() == new.namelist()
    changed = [name for name in old.namelist() if old.read(name) != new.read(name)]
    assert set(changed) == set(replacements), changed
test_names = ['WeeklyScheduleTest', 'ReminderSoundPolicyTest', 'MedicationFollowupPolicyTest', 'ReminderTextTest']
tests = work / 'tests'
tests.mkdir(exist_ok=True)
subprocess.run([str(jdk / 'javac.exe'), '--release', '8', '-encoding', 'UTF-8', '-cp', str(candidate), '-d', str(tests),
                *[str(root / f'tests/native/{name}.java') for name in test_names]], check=True)
for name in test_names:
    subprocess.run([str(jdk / 'java.exe'), '-ea', '-cp', os.pathsep.join(map(str, [tests, candidate])),
                    'com.jakob.medication.' + name], check=True)
output = io.BytesIO()
with ZipFile(io.BytesIO(before)) as old, ZipFile(output, 'w', ZIP_DEFLATED) as new:
    for info in old.infolist():
        new.writestr(info, jar_bytes.getvalue() if info.filename == 'classes.jar' else old.read(info.filename))
with ZipFile(io.BytesIO(before)) as old, ZipFile(io.BytesIO(output.getvalue())) as new:
    assert old.namelist() == new.namelist()
    assert all(old.read(name) == new.read(name) for name in old.namelist() if name != 'classes.jar')
assert target.read_bytes() == before, 'AAR changed during compilation'
target.write_bytes(output.getvalue())
report = {'changedClasses': changed, 'otherClassesUnchanged': True, 'nonClassAarEntriesUnchanged': True,
          'packagedTestsPassed': test_names, 'sha256': hashlib.sha256(target.read_bytes()).hexdigest()}
(work / 'verification.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report, indent=2))
