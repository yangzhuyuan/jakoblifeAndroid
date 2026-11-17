from pathlib import Path
import subprocess

root = Path.cwd()
work = root / '.tmp/bp-ios-reference/result-check'
work.mkdir(parents=True, exist_ok=True)
src = root / 'nativeplugins/Jakob-BPReader/src/android/com/jakob/bpreader/live'
activity = (src / 'LiveScanActivity.java').read_text(encoding='utf8')
method = activity[activity.index('    private void handleResult('):activity.index('    private int cameraRotation()')]
harness = r'''
package com.jakob.bpreader.live;
import java.util.HashMap;
import java.util.Map;
public final class LiveScanResultCheck {
    static final int RESULT_OK = -1;
    static final String EXTRA_RESULT = "bpLiveResult";
    final LiveScanConsensus consensus = new LiveScanConsensus();
    final Text status = new Text();
    final Messages messages = new Messages();
    boolean dialogOpen, paused;
    int generation, finishes, resultCode, vibrations;
    Intent delivered;
    static final class Text { String value; void setText(String s) { value=s; } }
    static final class Messages { String text(String s) { return s; } }
    static final class Intent {
        String result;
        Intent putExtra(String key, String value) {
            if (!EXTRA_RESULT.equals(key)) throw new AssertionError("Result key changed");
            result=value; return this;
        }
    }
    static final class JSONObject {
        final Map<String,Object> values = new HashMap<>();
        JSONObject put(String k,Object v) { values.put(k,v); return this; }
        String optString(String k) { return String.valueOf(values.get(k)); }
        JSONObject optJSONObject(String k) { return (JSONObject)values.get(k); }
        public String toString() { return values.toString(); }
    }
    void runOnUiThread(Runnable action) { action.run(); }
    void vibrate() { vibrations++; }
    Intent resultIntent() { return new Intent(); }
    void setResult(int code, Intent data) { resultCode=code; delivered=data; }
    void finish() { finishes++; }
    static JSONObject reading(String state) {
        return new JSONObject().put("status",state).put("readings",
            new JSONObject().put("systolic",109).put("diastolic",74).put("pulse",57));
    }
    static void check(boolean ok,String why) { if(!ok) throw new AssertionError(why); }
    public static void main(String[] args) {
        for (boolean focused : new boolean[]{false,true}) {
            LiveScanResultCheck page = new LiveScanResultCheck();
            JSONObject result=reading("recognized");
            page.handleResult(result,true,focused,10000,13000);
            check(page.finishes==1,"Clear recognized readings must finish immediately, focused="+focused);
            check(page.resultCode==RESULT_OK && page.delivered!=null,"Successful result must be returned");
            check(page.delivered.result.equals(result.toString()),"The original reading payload must be returned");
            check(page.paused && page.dialogOpen && page.generation==1,"Success must stop subsequent frame callbacks");
            check(page.status.value.startsWith("已读取："),"Only completed readings show success");
            check(result.values.get("focusConfirmed").equals(focused),"Focus remains metadata");
            check(result.values.get("qualityGatePassed").equals(true),"Clear-frame validation remains required");
        }
        LiveScanResultCheck blurry = new LiveScanResultCheck();
        blurry.handleResult(reading("recognized"),false,true,10000,10100);
        check(blurry.finishes==0 && blurry.delivered==null,"A blurry frame must not finish even when focus is confirmed");
        check(!blurry.paused && !blurry.dialogOpen,"Blurred results keep scanning available");
        check(blurry.status.value.startsWith("请保持稳定"),"Blurred results show review status");
        LiveScanResultCheck failed = new LiveScanResultCheck();
        failed.handleResult(reading("failed"),true,true,10000,10100);
        check(failed.finishes==0 && failed.delivered==null,"Unrecognized frames keep scanning");
        LiveScanResultCheck missing = new LiveScanResultCheck();
        missing.handleResult(new JSONObject().put("status","recognized"),true,true,10000,10100);
        check(missing.finishes==0,"Missing readings cannot finish scanning");
        System.out.println("Live result flow passed: immediate clear result, blur/failure rejection, payload and terminal state.");
    }
'''
(work / 'LiveScanResultCheck.java').write_text(harness + method + '\n}\n',encoding='utf8')
jdk = Path('C:/Program Files/java/jdk-11.0.24/bin')
subprocess.run([str(jdk/'javac.exe'),'--release','8','-encoding','UTF-8','-d',str(work),
                str(src/'LiveScanConsensus.java'),str(work/'LiveScanResultCheck.java')],check=True)
subprocess.run([str(jdk/'java.exe'),'-ea','-cp',str(work),'com.jakob.bpreader.live.LiveScanResultCheck'],check=True)
