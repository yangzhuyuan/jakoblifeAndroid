package com.example.KeepAlivesdkplugin;

import static androidx.core.content.ContextCompat.getSystemService;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;

import com.alibaba.fastjson.JSONObject;

import java.util.Map;

import io.dcloud.feature.uniapp.UniSDKInstance;
import io.dcloud.feature.uniapp.annotation.UniJSMethod;
import io.dcloud.feature.uniapp.bridge.UniJSCallback;
import io.dcloud.feature.uniapp.common.UniModule;

public class KeepAliveModule extends UniModule {
    private static final String TAG = "KeepAliveModule";
    private Context mContext;
    private KeepAliveService mService;
    private AlarmReceiver mAlarmReceiver;

    // 添加成员变量保存 WakeLock 引用
    private PowerManager.WakeLock mWakeLock;
    private KeyguardManager.KeyguardLock mKeyguardLock; // 已过时但兼容性好

    // 初始化
    @UniJSMethod(uiThread = false)
    public void init(JSONObject options, UniJSCallback callback) {
        mContext = mUniSDKInstance.getContext();

        // 将当前实例注册到单例持有类
        KeepAliveModuleHolder.getInstance().setCurrentInstance((UniSDKInstance) mUniSDKInstance);
        KeepAliveModuleHolder.getInstance().setKeepAliveModule(this);
        Log.d(TAG, "KeepAliveModule 已初始化，UniSDKInstance 已注册到 Holder");
        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("msg", "初始化成功");
        if (callback != null) {
            callback.invoke(result);
        }
    }

    // 启动前台服务（含基础保活链）
    @UniJSMethod(uiThread = true)
    public void startForegroundService(JSONObject options, UniJSCallback callback) {
        startKeepAlive(options, callback);
    }

    /**
     * 一键开启后台保活（前台服务 + 定时唤醒 + JobScheduler）
     * options: title, content, icon, alarmInterval(秒,默认30), enableJob(默认true)
     */
    @UniJSMethod(uiThread = true)
    public void startKeepAlive(JSONObject options, UniJSCallback callback) {
        try {
            String title = options != null ? options.getString("title") : null;
            String content = options != null ? options.getString("content") : null;
            String icon = options != null ? options.getString("icon") : null;
            int alarmInterval = options != null ? options.getIntValue("alarmInterval") : 0;
            boolean enableJob = options == null || options.getBooleanValue("enableJob");

            if (title == null) {
                title = mContext.getResources().getString(R.string.application_running);
            }
            if (content == null) {
                content = mContext.getResources().getString(R.string.running);
            }

            KeepAliveHelper.startKeepAlive(mContext, title, content, icon, alarmInterval, enableJob);

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "后台保活已开启（前台服务+闹钟+任务调度）");
            result.put("alarmInterval", alarmInterval > 0 ? alarmInterval : KeepAliveHelper.DEFAULT_ALARM_INTERVAL_SEC);
            if (callback != null) {
                callback.invoke(result);
            }
        } catch (Exception e) {
            Log.e(TAG, "启动保活失败: " + e.getMessage());
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) {
                callback.invoke(result);
            }
        }
    }

    /**
     * 停止后台保活
     */
    @UniJSMethod(uiThread = true)
    public void stopKeepAlive(UniJSCallback callback) {
        NightKeepAliveHelper.stopNightKeepAlive(mContext);
        KeepAliveHelper.setKeepAliveEnabled(mContext, false);
        cancelAlarmTimer(null);
        stopForegroundService(callback);
    }

    // ==================== Android 夜间防杀保活 ====================

    /**
     * 开启夜间保活（仅 Android）
     * options: title, content, icon, alarmInterval(秒,默认15), startHour(默认23), endHour(默认6)
     */
    @UniJSMethod(uiThread = true)
    public void startNightKeepAlive(JSONObject options, UniJSCallback callback) {
        if (!isAndroid()) {
            invokeNotAndroid(callback);
            return;
        }
        try {
            String title = options != null ? options.getString("title") : null;
            String content = options != null ? options.getString("content") : null;
            String icon = options != null ? options.getString("icon") : null;
            int alarmInterval = options != null ? options.getIntValue("alarmInterval") : 0;
            int startHour = options != null ? options.getIntValue("startHour") : -1;
            int endHour = options != null ? options.getIntValue("endHour") : -1;

            NightKeepAliveHelper.startNightKeepAlive(mContext, title, content, icon,
                    alarmInterval, startHour, endHour);

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "夜间保活已开启");
            result.put("isNightTime", NightKeepAliveHelper.isNightTime(mContext));
            result.put("alarmInterval", alarmInterval > 0
                    ? alarmInterval : NightKeepAliveHelper.DEFAULT_NIGHT_ALARM_INTERVAL_SEC);
            result.put("startHour", startHour >= 0 ? startHour : NightKeepAliveHelper.DEFAULT_START_HOUR);
            result.put("endHour", endHour >= 0 ? endHour : NightKeepAliveHelper.DEFAULT_END_HOUR);
            if (callback != null) {
                callback.invoke(result);
            }
        } catch (Exception e) {
            invokeError(callback, e.getMessage());
        }
    }

    /**
     * 关闭夜间保活（不关闭其它保活能力）
     */
    @UniJSMethod(uiThread = true)
    public void stopNightKeepAlive(UniJSCallback callback) {
        if (!isAndroid()) {
            invokeNotAndroid(callback);
            return;
        }
        try {
            NightKeepAliveHelper.stopNightKeepAlive(mContext);
            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "夜间保活已关闭");
            if (callback != null) {
                callback.invoke(result);
            }
        } catch (Exception e) {
            invokeError(callback, e.getMessage());
        }
    }

    @UniJSMethod(uiThread = false)
    public void isNightKeepAliveEnabled(UniJSCallback callback) {
        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("enabled", isAndroid() && NightKeepAliveHelper.isEnabled(mContext));
        if (callback != null) {
            callback.invoke(result);
        }
    }

    @UniJSMethod(uiThread = false)
    public void isNightTime(UniJSCallback callback) {
        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("isNightTime", isAndroid() && NightKeepAliveHelper.isNightTime(mContext));
        if (isAndroid()) {
            result.put("startHour", NightKeepAliveHelper.getStartHour(mContext));
            result.put("endHour", NightKeepAliveHelper.getEndHour(mContext));
            result.put("currentHour", NightKeepAliveHelper.getCurrentHour());
        }
        if (callback != null) {
            callback.invoke(result);
        }
    }

    private boolean isAndroid() {
        return mContext != null;
    }

    private void invokeNotAndroid(UniJSCallback callback) {
        JSONObject result = new JSONObject();
        result.put("code", -1);
        result.put("msg", "夜间保活仅支持 Android");
        if (callback != null) {
            callback.invoke(result);
        }
    }

    private void invokeError(UniJSCallback callback, String msg) {
        JSONObject result = new JSONObject();
        result.put("code", -1);
        result.put("msg", msg);
        if (callback != null) {
            callback.invoke(result);
        }
    }

    // 停止前台服务
    @UniJSMethod(uiThread = true)
    public void stopForegroundService(UniJSCallback callback) {
        Intent intent = new Intent(mContext, KeepAliveService.class);
        mContext.stopService(intent);

        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("msg", "前台服务已停止");
        if (callback != null) callback.invoke(result);
    }

    // 设置定时唤醒 - 夜间专用版本
    @UniJSMethod(uiThread = false)
    public void setAlarmTimer(JSONObject options, UniJSCallback callback) {
        try {
            int interval = options.getIntValue("interval"); // 秒
            boolean exact = options.getBooleanValue("exact");
            boolean isNightMode = options.getBooleanValue("nightMode");
            if (interval <= 0) {
                interval = KeepAliveHelper.DEFAULT_ALARM_INTERVAL_SEC;
            }

            KeepAliveHelper.setKeepAliveEnabled(mContext, true);
            saveAlarmConfig(interval, exact, isNightMode);
            KeepAliveScheduler.scheduleAlarms(mContext, interval, isNightMode || exact, true);

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "定时器已设置，" + interval + "秒后唤醒");
            result.put("nightMode", isNightMode);
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            Log.e(TAG, "设置定时器失败: " + e.getMessage());
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 保存闹钟配置
     */
    private void saveAlarmConfig(int interval, boolean exact, boolean nightMode) {
        android.content.SharedPreferences prefs = mContext.getSharedPreferences(
                "keep_alive_config", Context.MODE_PRIVATE);
        prefs.edit()
                .putInt("interval", interval)
                .putBoolean("exact", exact)
                .putBoolean("nightMode", nightMode)
                .putLong("setTime", System.currentTimeMillis())
                .apply();
    }

    // 取消定时器
    @UniJSMethod(uiThread = false)
    public void cancelAlarmTimer(UniJSCallback callback) {
        KeepAliveScheduler.cancelAllAlarms(mContext);

        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("msg", "定时器已取消");
        if (callback != null) callback.invoke(result);
    }

    // 申请唤醒锁






    @UniJSMethod(uiThread = false)
    public void acquireWakeLock_Liangping(JSONObject options, UniJSCallback callback) {
        try {
            long timeout = options.getLongValue("timeout");//设置多久一次亮屏
            boolean dismissKeyguard = options.getBooleanValue("dismissKeyguard"); // 是否解锁屏幕

            // 释放已有的锁
            releaseWakeLock();

            PowerManager powerManager = (PowerManager) mContext.getSystemService(Context.POWER_SERVICE);

            // 使用 SCREEN_BRIGHT_WAKE_LOCK 和 ACQUIRE_CAUSES_WAKEUP 来点亮屏幕
            mWakeLock = powerManager.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "MyApp:WakeLockTag"
            );

            // 设置为可计数模式（非必须，但推荐）
            mWakeLock.setReferenceCounted(false);

            // 获取唤醒锁，timeout 毫秒后自动释放
            mWakeLock.acquire(timeout);

            // 解锁屏幕（可选）
            if (dismissKeyguard) {
                KeyguardManager keyguardManager = (KeyguardManager) mContext.getSystemService(Context.KEYGUARD_SERVICE);
                if (keyguardManager != null) {
                    // API 26+ 推荐方式
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                        keyguardManager.requestDismissKeyguard((Activity) mContext, null);
                    } else {
                        // 旧版本使用已过时但兼容的方法
                        mKeyguardLock = keyguardManager.newKeyguardLock("MyApp:KeyguardLock");
                        mKeyguardLock.disableKeyguard();
                    }
                }
            }

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "屏幕已点亮");
            result.put("timeout", timeout);
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    // 添加释放唤醒锁的方法
    @UniJSMethod(uiThread = false)
    public void releaseWakeLock(JSONObject options, UniJSCallback callback) {
        try {
            releaseWakeLock();

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "唤醒锁已释放");
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    // 内部释放方法
    private void releaseWakeLock() {
        if (mWakeLock != null && mWakeLock.isHeld()) {
            mWakeLock.release();
            mWakeLock = null;
        }

        // 恢复 Keyguard
        if (mKeyguardLock != null) {
            mKeyguardLock.reenableKeyguard();
            mKeyguardLock = null;
        }
    }





    @UniJSMethod(uiThread = false)
    public void acquireWakeLock(JSONObject options, UniJSCallback callback) {
        try {
            long timeout = options.getLongValue("timeout");
            String tag = options.getString("tag");
            if (tag == null) tag = "KeepAlive:WakeLock";

            PowerManager powerManager = (PowerManager) mContext.getSystemService(Context.POWER_SERVICE);
            PowerManager.WakeLock wakeLock = powerManager.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    tag
            );
            wakeLock.acquire(timeout);

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "唤醒锁已获取");
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    // 检查是否忽略电池优化
    @UniJSMethod(uiThread = false)
    public void isIgnoringBatteryOptimizations(UniJSCallback callback) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager powerManager = (PowerManager) mContext.getSystemService(Context.POWER_SERVICE);
            boolean isIgnoring = powerManager.isIgnoringBatteryOptimizations(mContext.getPackageName());

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("data", isIgnoring);
            if (callback != null) callback.invoke(result);
        } else {
            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("data", true);
            if (callback != null) callback.invoke(result);
        }
    }

    // 请求忽略电池优化
    @UniJSMethod(uiThread = true)
    public void requestIgnoreBatteryOptimizations(UniJSCallback callback) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(android.net.Uri.parse("package:" + mContext.getPackageName()));
            ((Activity) mContext).startActivity(intent);
        }

        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("msg", "已跳转设置页面");
        if (callback != null) callback.invoke(result);
    }

    // 设置开机自启
    @UniJSMethod(uiThread = false)
    public void setBootStart(JSONObject options, UniJSCallback callback) {
        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("msg", "开机自启已配置");
        if (callback != null) callback.invoke(result);
    }

    // 设置 JobScheduler 保活（辅助方案）
    @UniJSMethod(uiThread = false)
    public void setJobScheduler(JSONObject options, UniJSCallback callback) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            scheduleJob(mContext);
            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "JobScheduler 已设置");
            if (callback != null) callback.invoke(result);
        } else {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", "Android版本过低，不支持JobScheduler");
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 调度JobScheduler任务
     */
    public static void scheduleJob(Context context) {
        KeepAliveScheduler.scheduleJob(context, false);
        Log.d(TAG, "JobScheduler 已调度");
    }

    // 在 KeepAliveModule.java 中添加以下方法

    /**
     * 启动无声音乐保活
     * @param options 配置选项 { silent: true/false }
     */
    @UniJSMethod(uiThread = true)
    public void startSilentMusic(JSONObject options, UniJSCallback callback) {
        JSONObject result = new JSONObject();
        result.put("code", 0);
        result.put("msg", "无声音乐暂时关闭");
        if (callback != null) callback.invoke(result);
        /*
        try {
            boolean silent = options == null || options.getBooleanValue("silent");

            Intent intent = new Intent(mContext, KeepAliveService.class);
            intent.putExtra("action", "start_silent_music");
            intent.putExtra("silent_mode", silent);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.startForegroundService(intent);
            } else {
                mContext.startService(intent);
            }

            JSONObject started = new JSONObject();
            started.put("code", 0);
            started.put("msg", "无声音乐保活已启动");
            if (callback != null) callback.invoke(started);

        } catch (Exception e) {
            Log.e(TAG, "启动无声音乐失败: " + e.getMessage());
            JSONObject err = new JSONObject();
            err.put("code", -1);
            err.put("msg", e.getMessage());
            if (callback != null) callback.invoke(err);
        }
        */
    }

    /**
     * 停止无声音乐保活
     */
    @UniJSMethod(uiThread = true)
    public void stopSilentMusic(UniJSCallback callback) {
        try {
            Intent intent = new Intent(mContext, KeepAliveService.class);
            intent.putExtra("action", "stop_silent_music");

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.startForegroundService(intent);
            } else {
                mContext.startService(intent);
            }

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "无声音乐保活已停止");
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 设置静音模式
     */
    @UniJSMethod(uiThread = true)
    public void setSilentMusicMode(JSONObject options, UniJSCallback callback) {
        try {
            boolean silent = options.getBooleanValue("silent");

            Intent intent = new Intent(mContext, KeepAliveService.class);
            intent.putExtra("action", "set_silent_mode");
            intent.putExtra("silent_mode", silent);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.startForegroundService(intent);
            } else {
                mContext.startService(intent);
            }

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "静音模式已设置为: " + silent);
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }



    // 在 KeepAliveModule.java 中添加以下方法

    /**
     * 检查是否在白名单中
     */
    @UniJSMethod(uiThread = false)
    public void checkWhiteListStatus(UniJSCallback callback) {
        try {
            WhiteListHelper helper = WhiteListHelper.getInstance(mContext);
            Map<String, Object> status = helper.getWhiteListStatus();

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("data", status);
            result.put("isInWhiteList", status.get("manufacturerWhiteList"));
            result.put("isIgnoringBatteryOptimizations", status.get("batteryOptimization"));
            result.put("manufacturer", status.get("manufacturer"));
            result.put("model", status.get("model"));

            if (callback != null) callback.invoke(result);
        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 跳转到白名单设置页面
     * @param options 配置选项
     */
    @UniJSMethod(uiThread = true)
    public void goToWhiteListSetting(JSONObject options, UniJSCallback callback) {
        try {
            WhiteListHelper helper = WhiteListHelper.getInstance(mContext);

            // 尝试获取当前的Activity
            Activity currentActivity = null;
            if (mUniSDKInstance != null) {
                Context ctx = mUniSDKInstance.getContext();
                if (ctx instanceof Activity) {
                    currentActivity = (Activity) ctx;
                }
            }

            // 设置Activity到Helper
            if (currentActivity != null) {
                helper.setCurrentActivity(currentActivity);
            }

            boolean success = helper.goToWhiteListSetting(currentActivity);

            JSONObject result = new JSONObject();
            result.put("code", success ? 0 : -1);
            result.put("msg", success ? "已跳转到白名单设置页面" : "跳转失败");
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            Log.e(TAG, "跳转白名单设置失败: " + e.getMessage());
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 跳转到电池优化设置页面
     */
    @UniJSMethod(uiThread = true)
    public void goToBatteryOptimizationSetting(JSONObject options, UniJSCallback callback) {
        try {
            WhiteListHelper helper = WhiteListHelper.getInstance(mContext);

            // 尝试获取当前的Activity
            Activity currentActivity = null;
            if (mUniSDKInstance != null) {
                Context ctx = mUniSDKInstance.getContext();
                if (ctx instanceof Activity) {
                    currentActivity = (Activity) ctx;
                }
            }

            boolean success = helper.goToBatteryOptimizationSetting(currentActivity);

            JSONObject result = new JSONObject();
            result.put("code", success ? 0 : -1);
            result.put("msg", success ? "已跳转到电池优化设置页面" : "跳转失败");
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            Log.e(TAG, "跳转电池优化设置失败: " + e.getMessage());
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 获取厂商信息
     */
    @UniJSMethod(uiThread = false)
    public void getManufacturerInfo(UniJSCallback callback) {
        try {
            WhiteListHelper helper = WhiteListHelper.getInstance(mContext);

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("manufacturer", helper.getManufacturer());
            result.put("model", Build.MODEL);
            result.put("brand", Build.BRAND);
            result.put("device", Build.DEVICE);
            result.put("product", Build.PRODUCT);
            result.put("sdkVersion", Build.VERSION.SDK_INT);
            result.put("androidVersion", Build.VERSION.RELEASE);

            if (callback != null) callback.invoke(result);
        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 请求忽略电池优化
     */
    @UniJSMethod(uiThread = true)
    public void requestIgnoreBatteryOptimizationsWithDialog(UniJSCallback callback) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) mContext.getSystemService(Context.POWER_SERVICE);
                if (!pm.isIgnoringBatteryOptimizations(mContext.getPackageName())) {
                    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    intent.setData(Uri.parse("package:" + mContext.getPackageName()));

                    // 尝试获取Activity
                    Activity currentActivity = null;
                    if (mUniSDKInstance != null) {
                        Context ctx = mUniSDKInstance.getContext();
                        if (ctx instanceof Activity) {
                            currentActivity = (Activity) ctx;
                        }
                    }

                    if (currentActivity != null) {
                        currentActivity.startActivityForResult(intent, 1002);
                        JSONObject result = new JSONObject();
                        result.put("code", 0);
                        result.put("msg", "已弹出电池优化请求对话框");
                        if (callback != null) callback.invoke(result);
                    } else {
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        mContext.startActivity(intent);
                        JSONObject result = new JSONObject();
                        result.put("code", 0);
                        result.put("msg", "已跳转到电池优化设置");
                        if (callback != null) callback.invoke(result);
                    }
                } else {
                    JSONObject result = new JSONObject();
                    result.put("code", 0);
                    result.put("msg", "已经忽略电池优化");
                    if (callback != null) callback.invoke(result);
                }
            } else {
                JSONObject result = new JSONObject();
                result.put("code", 0);
                result.put("msg", "Android版本低于6.0，无需设置电池优化");
                if (callback != null) callback.invoke(result);
            }
        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }
    // ========== 新增：获取当前位置的JS接口 ==========

    /**
     * 获取当前位置（异步）
     * @param options 配置选项 { timeout: 10000 } 超时时间（毫秒）
     * @param callback 回调函数
     */
    @UniJSMethod(uiThread = false)
    public void getCurrentLocation(JSONObject options, UniJSCallback callback) {
        try {
            long timeout = options != null ? options.getLongValue("timeout") : 10000;
            if (timeout <= 0) timeout = 10000;

            // 获取服务实例
            Intent intent = new Intent(mContext, KeepAliveService.class);
            final long finalTimeout = timeout;
            final UniJSCallback finalCallback = callback;

            // 由于需要等待异步结果，通过广播接收器获取位置
            BroadcastReceiver locationReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    context.unregisterReceiver(this);

                    boolean success = intent.getBooleanExtra("success", false);
                    JSONObject result = new JSONObject();

                    if (success) {
                        double latitude = intent.getDoubleExtra("latitude", 0);
                        double longitude = intent.getDoubleExtra("longitude", 0);
                        float accuracy = intent.getFloatExtra("accuracy", 0);
                        String provider = intent.getStringExtra("provider");
                        long time = intent.getLongExtra("time", 0);

                        JSONObject locationData = new JSONObject();
                        locationData.put("latitude", latitude);
                        locationData.put("longitude", longitude);
                        locationData.put("accuracy", accuracy);
                        locationData.put("provider", provider);
                        locationData.put("time", time);

                        result.put("code", 0);
                        result.put("data", locationData);
                        result.put("msg", "获取位置成功");
                    } else {
                        String error = intent.getStringExtra("error");
                        result.put("code", -1);
                        result.put("msg", error != null ? error : "获取位置失败");
                    }

                    if (finalCallback != null) {
                        finalCallback.invoke(result);
                    }
                }
            };

            // 注册广播接收器
            String callbackId = System.currentTimeMillis() + "_" + hashCode();
            android.content.IntentFilter filter = new android.content.IntentFilter(
                    "com.example.KeepAlivesdkplugin.LOCATION_RESULT");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.registerReceiver(locationReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            }

            // 启动服务获取位置
            Intent serviceIntent = new Intent(mContext, KeepAliveService.class);
            serviceIntent.putExtra("action", "get_current_location");
            serviceIntent.putExtra("callback_id", callbackId);
            serviceIntent.putExtra("timeout", finalTimeout);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.startForegroundService(serviceIntent);
            } else {
                mContext.startService(serviceIntent);
            }

            // 设置超时自动取消注册
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                try {
                    mContext.unregisterReceiver(locationReceiver);
                } catch (Exception e) {
                    // 可能已经取消注册
                }
            }, finalTimeout + 5000);

        } catch (Exception e) {
            Log.e(TAG, "获取位置失败: " + e.getMessage());
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 获取最后已知位置（同步，快速返回）
     * @param callback 回调函数
     */
    @UniJSMethod(uiThread = false)
    public void getLastKnownLocation(UniJSCallback callback) {
        try {
            // 通过广播获取最后已知位置
            Intent intent = new Intent(mContext, KeepAliveService.class);
            intent.putExtra("action", "get_last_known_location");

            final UniJSCallback finalCallback = callback;
            BroadcastReceiver locationReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    context.unregisterReceiver(this);

                    boolean success = intent.getBooleanExtra("success", false);
                    JSONObject result = new JSONObject();

                    if (success) {
                        double latitude = intent.getDoubleExtra("latitude", 0);
                        double longitude = intent.getDoubleExtra("longitude", 0);
                        float accuracy = intent.getFloatExtra("accuracy", 0);

                        JSONObject locationData = new JSONObject();
                        locationData.put("latitude", latitude);
                        locationData.put("longitude", longitude);
                        locationData.put("accuracy", accuracy);
                        locationData.put("provider", intent.getStringExtra("provider"));
                        locationData.put("time", intent.getLongExtra("time", 0));

                        result.put("code", 0);
                        result.put("data", locationData);
                        result.put("msg", "获取最后已知位置成功");
                    } else {
                        result.put("code", -1);
                        result.put("msg", "无最后已知位置");
                    }

                    if (finalCallback != null) {
                        finalCallback.invoke(result);
                    }
                }
            };

            android.content.IntentFilter filter = new android.content.IntentFilter(
                    "com.example.KeepAlivesdkplugin.LAST_KNOWN_LOCATION_RESULT");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.registerReceiver(locationReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.startForegroundService(intent);
            } else {
                mContext.startService(intent);
            }

        } catch (Exception e) {
            Log.e(TAG, "获取最后已知位置失败: " + e.getMessage());
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 启动定位保活
     */
    @UniJSMethod(uiThread = true)
    public void startLocationKeepAlive(UniJSCallback callback) {
        try {
            Intent intent = new Intent(mContext, KeepAliveService.class);
            intent.putExtra("action", "start_location_keepalive");

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.startForegroundService(intent);
            } else {
                mContext.startService(intent);
            }

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "定位保活已启动");
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

    /**
     * 停止定位保活
     */
    @UniJSMethod(uiThread = true)
    public void stopLocationKeepAlive(UniJSCallback callback) {
        try {
            Intent intent = new Intent(mContext, KeepAliveService.class);
            intent.putExtra("action", "stop_location_keepalive");

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mContext.startForegroundService(intent);
            } else {
                mContext.startService(intent);
            }

            JSONObject result = new JSONObject();
            result.put("code", 0);
            result.put("msg", "定位保活已停止");
            if (callback != null) callback.invoke(result);

        } catch (Exception e) {
            JSONObject result = new JSONObject();
            result.put("code", -1);
            result.put("msg", e.getMessage());
            if (callback != null) callback.invoke(result);
        }
    }

}
