import concurrent.futures, json, pathlib, sqlite3, subprocess, sys, tempfile, urllib.parse, urllib.request

sys.stdout.reconfigure(encoding='utf-8')
adb = r'D:\HBuilderX.4.66.2025051912\HBuilderX\plugins\launcher-tools\tools\adbs\adb.exe'
with tempfile.TemporaryDirectory(prefix='medication-read-') as folder:
    db = pathlib.Path(folder) / 'storage.db'
    db.write_bytes(subprocess.check_output([adb, 'exec-out', 'run-as', 'com.work.jakob', 'cat', 'databases/DCStorage']))
    connection = sqlite3.connect('file:' + db.as_posix() + '?mode=ro', uri=True)
    stored = dict(connection.execute('SELECT key,value FROM DC_1407727751_storage WHERE key IN (?,?,?)', ('token', 'userid', 'URL_APP_IP')))
    connection.close()

def decode(value):
    try:
        obj = json.loads(value)
        return obj.get('data', obj.get('value')) if isinstance(obj, dict) else obj
    except ValueError:
        return value

stored = {key: decode(value) for key, value in stored.items()}
base = stored['URL_APP_IP'].rstrip('/')
assert base.startswith('https://')
headers = {'Authorization': 'Bearer ' + stored['token'], 'content-type': 'application/json'}

def request(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    with urllib.request.urlopen(urllib.request.Request(base + path, data=data, headers=headers), timeout=20) as response:
        result = json.load(response)
    assert result.get('code') == 200, (path.split('?')[0], result.get('code'))
    return result

kinds = ['MedicationReminder', 'MedicationReminderHistory', 'MedicationReminderChecks', 'BloodPressureReminderHistory', 'BloodPressureReminderChecks']
def read_records(kind):
    result = request('/prod-api/device/data/list?' + urllib.parse.urlencode({'dataType': kind}))
    rows = result.get('rows', [])
    if not rows: return {'version': 1, 'records': {}}
    value = rows[0]['data']
    return json.loads(value) if isinstance(value, str) else value
bp_query = {
    'deviceSn': [stored['userid']], 'dataType': 'pressure',
    'slaveList': [{'slaveSn': '0', 'register': name} for name in ['highPressure', 'lowPressure']],
    'startTime': '2026-11-24 00:00:00', 'endTime': '2026-12-09 23:59:59'}
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    tasks = {kind: pool.submit(read_records, kind) for kind in kinds}
    bp_task = pool.submit(request, '/prod-api/device_app/query_log_v2', bp_query)
    records = {kind: task.result() for kind, task in tasks.items()}
    result = bp_task.result()

def keep(value, fields):
    return {key: value[key] for key in fields.split() if key in value}

def item(value):
    return keep(value, 'id enabled times weekdays')

plan = records['MedicationReminder']
plan = {**keep(plan, 'version reportBasis medicationStatus confirmedAllDrugs target'),
        'reminders': [item(value) for value in plan.get('reminders', [])],
        'versions': [{**keep(value, 'id startedAt endedAt timezone legacy medicationStatus confirmedAllDrugs'),
                      'items': [item(med) for med in value.get('items', [])]} for value in plan.get('versions', [])]}
safe = {'plan': plan, 'responses': {}}
for kind in kinds[1:]:
    safe['responses'][kind] = {'version': 1, 'records': {
        key: keep(value, 'id kind date time itemIds action at updatedAt completed scheduledAt recordedAt recordedTimeZone recordedOffsetMinutes confirmedAt actualAt')
        for key, value in records[kind].get('records', {}).items()}}

device_ids = {str(stored['userid']): 'account'}
fields = ('dateTime date dateStr time timestamp displayMeasuredAt displayTimezone measured_at_utc measuredAt measurementTs '
          'sbp dbp highPressure lowPressure timezone timeZone measurementTimezone recordedTimeZone recordedOffsetMinutes local_time localTime '
          'device_id deviceId deviceSn source device_type deviceType mode measurementMode quality_flag qualityFlag confirmed '
          'device_error motion_error posture device_measurement_id measurementId reading_id')
def pressure(value):
    value = keep(value, fields)
    for key in ['device_id', 'deviceId', 'deviceSn']:
        if key in value:
            original = str(value[key])
            if original not in device_ids:
                device_ids[original] = 'device-' + str(len(device_ids))
            value[key] = device_ids[original]
    return value
safe['rows'] = []
for row in result.get('data', result.get('rows', [])):
    value = pressure(row)
    obj = row.get('object')
    if isinstance(obj, str): obj = json.loads(obj)
    if isinstance(obj, dict) and isinstance(obj.get('details'), list):
        value['object'] = {'details': [pressure(detail) for detail in obj['details']]}
    safe['rows'].append(value)
safe['queryAccountId'] = 'account'
safe['displayTimezone'] = subprocess.check_output([adb, 'shell', 'getprop', 'persist.sys.timezone'], text=True).strip()
safe['now'] = int(subprocess.check_output([adb, 'shell', 'date', '+%s'], text=True).strip()) * 1000
out = pathlib.Path('.tmp/medication-no-data-20261207-input.json')
out.write_text(json.dumps(safe, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'saved': str(out), 'timezone': safe['displayTimezone'], 'versions': len(plan['versions']),
                  'reminders': plan['reminders'], 'BP_buckets': len(safe['rows']),
                  'record_counts': {kind: len(value['records']) for kind, value in safe['responses'].items()}}, ensure_ascii=False))
