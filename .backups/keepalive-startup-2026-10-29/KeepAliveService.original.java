package com.example.KeepAlivesdkplugin;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import java.util.Locale;

public class KeepAliveService extends Service {
    private static final String TAG = "KeepAliveService";
    private static final String CHANNEL_ID = "KeepAliveChannel";
    private static final int NOTIFICATION_ID = 1001;
    private static final int FOREGROUND_SERVICE_TYPES =
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                    | ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;

    private boolean foregroundStarted = false;

    // 防止频繁重启
    private static long lastDestroyTime = 0;
    private static final long RESTART_INTERVAL = 2000;
    private static int restartCount = 0;
    private static final int MAX_RESTART_COUNT = 5;

    private Handler mainHandler;

    // ========== 新增：无声音乐相关 ==========
    private SilentMusicPlayer silentMusicPlayer;
    private boolean enableSilentMusic = false;  // 无声音乐暂时关闭
    private boolean silentMode = true;          // 静音模式（true: 完全静音, false: 极低音量）
    // ====================================
// 在类的成员变量区域添加（在现有成员变量后面添加）
// ========== 新增：定位保活相关 ==========
    private LocationManagerHelper locationManagerHelper;
    private boolean enableLocationKeepAlive = false;  // 是否启用定位保活
    private LocationManagerHelper.LocationCallback locationCallback;
    private PowerManager.WakeLock locationWakeLock;  // 定位唤醒锁

    // ========== 屏幕定时唤醒 ==========
    private static final long SCREEN_WAKE_INTERVAL_MS = 10_000L;
    private static final long SCREEN_WAKE_HOLD_MS = 2_000L;
    private Runnable screenWakeRunnable;
    private PowerManager.WakeLock screenWakeLock;
    // ====================================

    // ========== 夜间防杀保活 ==========
    private Runnable nightWatchRunnable;
    private long lastChainRefreshAt = 0L;
    private static final long CHAIN_REFRESH_DEBOUNCE_MS = 1500L;
    // ====================================

    // ====================================
    @Override
    public void onCreate() {
        super.onCreate();
        mainHandler = new Handler(Looper.getMainLooper());
        createNotificationChannel();
        // ========== 新增：初始化定位管理类 ==========
        locationManagerHelper = LocationManagerHelper.getInstance(this);
        initLocationCallback();
        // ====================================
        // ========== 无声音乐暂时关闭 ==========
        // startSilentMusic();
        // ====================================
        // 获取定位唤醒锁（防止CPU休眠）
        acquireLocationWakeLock();
        startScreenWakeTimerIfNeeded();
        ensureForegroundStarted(null, null, null, false);
        ensureKeepAliveChain();
        restoreLocationKeepAliveState();
        startNightWatchIfNeeded();
        Log.d(TAG, "服务已创建");
    }

    // ========== 新增：初始化定位回调 ==========
    private void initLocationCallback() {
        locationCallback = new LocationManagerHelper.LocationCallback() {
            @Override
            public void onLocationReceived(android.location.Location location) {
                if (location != null && enableLocationKeepAlive) {
                    Log.d(TAG, "定位保活获取到位置: " + location.getLatitude() + ", " +
                            location.getLongitude() + ", 精度: " + location.getAccuracy());

                    // 发送广播通知JS层
                    sendLocationUpdateBroadcast(location);

                    // 可选：保存位置到本地
                    saveLocationToPrefs(location);
                }
            }

            @Override
            public void onError(String error) {
                Log.e(TAG, "定位保活错误: " + error);
                sendLocationErrorBroadcast(error);

                // 如果是权限问题，尝试重新请求
                if (error.contains("权限") && enableLocationKeepAlive) {
                    Log.w(TAG, "定位权限问题，30秒后重试");
                    mainHandler.postDelayed(() -> {
                        if (enableLocationKeepAlive) {
                            locationManagerHelper.startLocationKeepAlive(locationCallback);
                        }
                    }, 30000);
                }
            }
        };
    }
    /**
     * 保存位置到SharedPreferences
     */
    private void saveLocationToPrefs(android.location.Location location) {
        android.content.SharedPreferences prefs = getSharedPreferences(
                "location_data", Context.MODE_PRIVATE);
        prefs.edit()
                .putLong("last_lat", Double.doubleToRawLongBits(location.getLatitude()))
                .putLong("last_lng", Double.doubleToRawLongBits(location.getLongitude()))
                .putFloat("last_accuracy", location.getAccuracy())
                .putLong("last_time", location.getTime())
                .apply();
    }
    /**
     * 从SharedPreferences恢复定位保活状态
     */
    private void restoreLocationKeepAliveState() {
        android.content.SharedPreferences prefs = getSharedPreferences(
                "keep_alive_config", Context.MODE_PRIVATE);
        boolean wasEnabled = prefs.getBoolean("location_keepalive_enabled", false);

        if (wasEnabled) {
            Log.d(TAG, "恢复之前的定位保活状态");
            // 延迟启动，确保服务完全初始化
            mainHandler.postDelayed(() -> {
                if (locationManagerHelper.hasLocationPermission()) {
                    startLocationKeepAlive();
                } else {
                    Log.w(TAG, "没有定位权限，无法恢复定位保活");
                }
            }, 3000);
        }
    }
    /**
     * 发送位置更新广播
     */
    private void sendLocationUpdateBroadcast(android.location.Location location) {
        Intent broadcastIntent = new Intent("com.example.KeepAlivesdkplugin.LOCATION_UPDATE");
        broadcastIntent.putExtra("success", true);
        broadcastIntent.putExtra("latitude", location.getLatitude());
        broadcastIntent.putExtra("longitude", location.getLongitude());
        broadcastIntent.putExtra("accuracy", location.getAccuracy());
        broadcastIntent.putExtra("provider", location.getProvider());
        broadcastIntent.putExtra("time", location.getTime());
        broadcastIntent.putExtra("speed", location.getSpeed());
        broadcastIntent.putExtra("bearing", location.getBearing());
        sendBroadcast(broadcastIntent);
    }
    /**
     * 发送位置错误广播
     */
    private void sendLocationErrorBroadcast(String error) {
        Intent broadcastIntent = new Intent("com.example.KeepAlivesdkplugin.LOCATION_UPDATE");
        broadcastIntent.putExtra("success", false);
        broadcastIntent.putExtra("error", error);
        sendBroadcast(broadcastIntent);
    }
// ====================================

    // ========== 新增：启动无声音乐 ==========
    private void startSilentMusic() {
        // 无声音乐暂时关闭
        /*
        if (!enableSilentMusic) {
            Log.d(TAG, "无声音乐保活未启用");
            return;
        }

        try {
            silentMusicPlayer = SilentMusicPlayer.getInstance(this);
            silentMusicPlayer.start(silentMode);
            Log.d(TAG, "无声音乐保活已启动，静音模式: " + silentMode);
        } catch (Exception e) {
            Log.e(TAG, "启动无声音乐失败: " + e.getMessage());
        }
        */
    }

    /**
     * 停止无声音乐
     */
    private void stopSilentMusic() {
        if (silentMusicPlayer != null) {
            silentMusicPlayer.stop();
            silentMusicPlayer = null;
            Log.d(TAG, "无声音乐已停止");
        }
    }

    /**
     * 设置静音模式
     *
     * @param silent true: 完全静音, false: 极低音量
     */
    public void setSilentMusicMode(boolean silent) {
        this.silentMode = silent;
        if (silentMusicPlayer != null) {
            silentMusicPlayer.setSilentMode(silent);
        }
    }

    /**
     * 暂停无声音乐
     */
    public void pauseSilentMusic() {
        if (silentMusicPlayer != null) {
            silentMusicPlayer.pause();
        }
    }

    /**
     * 恢复无声音乐
     */
    public void resumeSilentMusic() {
        if (silentMusicPlayer != null) {
            silentMusicPlayer.resume();
        }
    }

    /**
     * 检查无声音乐是否正在播放
     */
    public boolean isSilentMusicPlaying() {
        return silentMusicPlayer != null && silentMusicPlayer.isPlaying();
    }
    // ====================================
    /**
     * 获取定位唤醒锁
     */
    private void acquireLocationWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            locationWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KeepAlive:LocationWakeLock");
            locationWakeLock.setReferenceCounted(false);
            locationWakeLock.acquire(24 * 60 * 60 * 1000L); // 持续24小时
            Log.d(TAG, "定位唤醒锁已获取");
        } catch (Exception e) {
            Log.e(TAG, "获取定位唤醒锁失败: " + e.getMessage());
        }
    }

    /**
     * 释放定位唤醒锁
     */
    private void releaseLocationWakeLock() {
        if (locationWakeLock != null && locationWakeLock.isHeld()) {
            try {
                locationWakeLock.release();
                Log.d(TAG, "定位唤醒锁已释放");
            } catch (Exception e) {
                Log.e(TAG, "释放定位唤醒锁失败: " + e.getMessage());
            }
        }
    }

    /**
     * 夜间保活开启时在夜间时段启动屏幕唤醒（打破 Doze，白天不启以省电）
     */
    private void startScreenWakeTimerIfNeeded() {
        stopScreenWakeTimer();
        if (!NightKeepAliveHelper.isEnabled(this) || !NightKeepAliveHelper.isNightTime(this)) {
            Log.d(TAG, "非夜间保活时段，跳过屏幕定时唤醒");
            return;
        }
        screenWakeRunnable = new Runnable() {
            @Override
            public void run() {
                if (NightKeepAliveHelper.isEnabled(KeepAliveService.this)
                        && NightKeepAliveHelper.isNightTime(KeepAliveService.this)) {
                    wakeScreen();
                    mainHandler.postDelayed(this, SCREEN_WAKE_INTERVAL_MS);
                }
            }
        };
        mainHandler.post(screenWakeRunnable);
        Log.d(TAG, "夜间屏幕定时唤醒已启动，间隔: " + (SCREEN_WAKE_INTERVAL_MS / 1000) + "秒");
    }

    /**
     * 停止屏幕定时唤醒
     */
    private void stopScreenWakeTimer() {
        if (screenWakeRunnable != null && mainHandler != null) {
            mainHandler.removeCallbacks(screenWakeRunnable);
            screenWakeRunnable = null;
        }
        releaseScreenWakeLock();
    }

    /**
     * 唤醒屏幕
     */
    @SuppressLint("WakelockTimeout")
    private void wakeScreen() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) {
                return;
            }
            if (screenWakeLock == null) {
                int flags = PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE;
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    flags |= PowerManager.SCREEN_BRIGHT_WAKE_LOCK;
                } else {
                    flags |= PowerManager.PARTIAL_WAKE_LOCK;
                }
                screenWakeLock = pm.newWakeLock(flags, "KeepAlive:ScreenWake");
                screenWakeLock.setReferenceCounted(false);
            }
            if (screenWakeLock.isHeld()) {
                screenWakeLock.release();
            }
            screenWakeLock.acquire(SCREEN_WAKE_HOLD_MS);
            Log.d(TAG, "屏幕已唤醒");
        } catch (Exception e) {
            Log.e(TAG, "唤醒屏幕失败: " + e.getMessage());
        }
    }

    /**
     * 释放屏幕唤醒锁
     */
    private void releaseScreenWakeLock() {
        if (screenWakeLock != null && screenWakeLock.isHeld()) {
            try {
                screenWakeLock.release();
                Log.d(TAG, "屏幕唤醒锁已释放");
            } catch (Exception e) {
                Log.e(TAG, "释放屏幕唤醒锁失败: " + e.getMessage());
            }
        }
        screenWakeLock = null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        boolean fromAlarm = intent != null && intent.getBooleanExtra("from_alarm", false);
        boolean fromBoot = intent != null && intent.getBooleanExtra("from_boot", false);
        boolean fromJob = intent != null && intent.getBooleanExtra("from_job", false);
        boolean autoKeepAlive = intent != null && intent.getBooleanExtra("auto_keep_alive", false);
        boolean fromNightKeepAlive = intent != null && intent.getBooleanExtra("from_night_keep_alive", false);

        String title = intent != null ? intent.getStringExtra("title") : null;
        String content = intent != null ? intent.getStringExtra("content") : null;
        String icon = intent != null ? intent.getStringExtra("icon") : null;
        if (fromNightKeepAlive || (NightKeepAliveHelper.isEnabled(this) && NightKeepAliveHelper.isNightTime(this))) {
            if (title == null) {
                title = getString(R.string.night_keep_alive_title);
            }
            if (content == null) {
                content = getString(R.string.night_keep_alive_content);
            }
        }
        ensureForegroundStarted(title, content, icon, fromAlarm);
        if (intent != null && "ACTION_STOP_SERVICE".equals(intent.getAction())) {
            Log.d(TAG, "收到停止服务请求");
            KeepAliveHelper.setKeepAliveEnabled(this, false);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (fromAlarm || fromBoot || fromJob || autoKeepAlive || fromNightKeepAlive) {
            Log.d(TAG, "保活链刷新: alarm=" + fromAlarm + ", boot=" + fromBoot + ", job=" + fromJob
                    + ", night=" + fromNightKeepAlive);
            refreshKeepAliveChainsDebounced();
            startScreenWakeTimerIfNeeded();
        }
        // ========== 处理无声音乐 / 定位等控制指令（必须先 startForeground）==========
        if (intent != null) {
            String action = intent.getStringExtra("action");
            if (action != null) {
                switch (action) {
                    case "start_silent_music":
                        boolean silent = intent.getBooleanExtra("silent_mode", true);
                        startSilentMusic();
                        setSilentMusicMode(silent);
                        return START_STICKY;
                    case "stop_silent_music":
                        stopSilentMusic();
                        return START_STICKY;
                    case "set_silent_mode":
                        boolean silentMode = intent.getBooleanExtra("silent_mode", true);
                        setSilentMusicMode(silentMode);
                        return START_STICKY;
                    case "get_current_location":
                        handleGetCurrentLocation(intent);
                        return START_STICKY;
                    case "get_last_known_location":
                        handleGetLastKnownLocation();
                        return START_STICKY;
                    case "start_location_keepalive":
                        startLocationKeepAlive();
                        return START_STICKY;
                    case "stop_location_keepalive":
                        stopLocationKeepAlive();
                        return START_STICKY;
                    case "start_night_keepalive":
                        handleStartNightKeepAlive(intent);
                        return START_STICKY;
                    case "stop_night_keepalive":
                        NightKeepAliveHelper.stopNightKeepAlive(this);
                        return START_STICKY;
                    default:
                        break;
                }
            }
        }
        restartCount = 0;
        return START_STICKY;
    }
    /**
     * 必须在 5 秒内调用，避免系统杀死未展示通知的前台服务
     */
    private void ensureForegroundStarted(String title, String content, String icon, boolean fromAlarm) {
        if (title == null) {
            title = getString(R.string.application_running);
        }
        if (content == null) {
            content = getString(R.string.running);
        }
        try {
            Notification notification = buildNotification(title, content, icon, fromAlarm);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, FOREGROUND_SERVICE_TYPES);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            foregroundStarted = true;
            Log.d(TAG, "前台服务通知已展示: " + title);
        } catch (Exception e) {
            Log.e(TAG, "启动前台服务失败: " + e.getMessage());
            refreshKeepAliveChainsDebounced();
        }
    }
    /**
     * 多重保活：闹钟链 + JobScheduler（服务存活时自动维持）
     */
    private void ensureKeepAliveChain() {
        android.content.SharedPreferences prefs = getSharedPreferences(
                KeepAliveHelper.PREFS_NAME, Context.MODE_PRIVATE);
        if (prefs.getLong(KeepAliveHelper.KEY_ALARM_SET_TIME, 0) == 0) {
            prefs.edit()
                    .putInt("interval", KeepAliveHelper.DEFAULT_ALARM_INTERVAL_SEC)
                    .putBoolean("exact", true)
                    .putBoolean("nightMode", false)
                    .putLong(KeepAliveHelper.KEY_ALARM_SET_TIME, System.currentTimeMillis())
                    .apply();
        }
        refreshKeepAliveChainsDebounced();
        KeepAliveScheduler.scheduleServiceRestart(this, 5000L);
    }
    private void refreshKeepAliveChainsDebounced() {
        long now = System.currentTimeMillis();
        if (now - lastChainRefreshAt < CHAIN_REFRESH_DEBOUNCE_MS) {
            return;
        }
        lastChainRefreshAt = now;
        KeepAliveScheduler.refreshAllChains(this);
    }
    // ========== 新增：定位保活处理方法 ==========
    /**
     * 处理获取当前位置请求
     */
    private void handleGetCurrentLocation(Intent intent) {
        String callbackId = intent.getStringExtra("callback_id");
        long timeout = intent.getLongExtra("timeout", 10000);
        String finalCallbackId = callbackId;
        locationManagerHelper.getCurrentLocation(new LocationManagerHelper.LocationCallback() {
            @Override
            public void onLocationReceived(Location location) {
                sendLocationResult(finalCallbackId, location, null);
            }
            @Override
            public void onError(String error) {
                sendLocationResult(finalCallbackId, null, error);
            }
        }, timeout);
    }
    /**
     * 处理获取最后已知位置请求
     */
    private void handleGetLastKnownLocation() {
        Location location = locationManagerHelper.getLastKnownLocation();
        Intent broadcastIntent = new Intent("com.example.KeepAlivesdkplugin.LAST_KNOWN_LOCATION_RESULT");
        if (location != null) {
            broadcastIntent.putExtra("success", true);
            broadcastIntent.putExtra("latitude", location.getLatitude());
            broadcastIntent.putExtra("longitude", location.getLongitude());
            broadcastIntent.putExtra("accuracy", location.getAccuracy());
            broadcastIntent.putExtra("provider", location.getProvider());
            broadcastIntent.putExtra("time", location.getTime());
        } else {
            broadcastIntent.putExtra("success", false);
            broadcastIntent.putExtra("error", "无法获取最后已知位置");
        }
        sendBroadcast(broadcastIntent);
    }
    /**
     * 发送定位结果
     */
    private void sendLocationResult(String callbackId, Location location, String error) {
        Intent broadcastIntent = new Intent("com.example.KeepAlivesdkplugin.LOCATION_RESULT");
        broadcastIntent.putExtra("callback_id", callbackId);
        if (location != null && error == null) {
            broadcastIntent.putExtra("success", true);
            broadcastIntent.putExtra("latitude", location.getLatitude());
            broadcastIntent.putExtra("longitude", location.getLongitude());
            broadcastIntent.putExtra("accuracy", location.getAccuracy());
            broadcastIntent.putExtra("provider", location.getProvider());
            broadcastIntent.putExtra("time", location.getTime());
        } else {
            broadcastIntent.putExtra("success", false);
            broadcastIntent.putExtra("error", error != null ? error : "定位失败");
        }
        sendBroadcast(broadcastIntent);
    }
    /**
     * 启动定位保活
     */
    private void startLocationKeepAlive() {
        if (enableLocationKeepAlive) {
            Log.d(TAG, "定位保活已处于运行状态");
            return;
        }
        enableLocationKeepAlive = true;
        // 检查权限
        if (!locationManagerHelper.hasLocationPermission()) {
            Log.e(TAG, "没有定位权限，无法启动定位保活");
            // 发送广播通知JS层
            sendLocationStatusBroadcast(false, "缺少定位权限");
            return;
        }
        // 检查GPS是否开启
        if (!locationManagerHelper.isGpsEnabled() && !isNetworkLocationEnabled()) {
            Log.w(TAG, "GPS和网络定位均未开启，定位效果可能不佳");
        }
        // 启动定位保活
        locationManagerHelper.startLocationKeepAlive(locationCallback);
        // 保存状态
        saveLocationKeepAliveState(true);
        // 更新通知显示定位保活状态
        updateNotificationWithLocationStatus();
        Log.d(TAG, "定位保活已启动（后台持续运行）");
        sendLocationStatusBroadcast(true, "定位保活已启动");
    }
    /**
     * 发送定位状态广播
     */
    private void sendLocationStatusBroadcast(boolean enabled, String message) {
        Intent broadcastIntent = new Intent("com.example.KeepAlivesdkplugin.LOCATION_STATUS");
        broadcastIntent.putExtra("enabled", enabled);
        broadcastIntent.putExtra("message", message);
        sendBroadcast(broadcastIntent);
    }
    /**
     * 停止定位保活
     */
    private void stopLocationKeepAlive() {
        if (!enableLocationKeepAlive) {
            return;
        }
        enableLocationKeepAlive = false;
        locationManagerHelper.stopLocationKeepAlive();
        saveLocationKeepAliveState(false);
        updateNotificationWithLocationStatus();
        Log.d(TAG, "定位保活已停止");
        sendLocationStatusBroadcast(false, "定位保活已停止");
    }
    /**
     * 检查网络定位是否启用
     */
    private boolean isNetworkLocationEnabled() {
        try {
            android.location.LocationManager lm = (android.location.LocationManager)
                    getSystemService(Context.LOCATION_SERVICE);
            return lm.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * 保存定位保活状态
     */
    private void saveLocationKeepAliveState(boolean enabled) {
        android.content.SharedPreferences prefs = getSharedPreferences(
                "keep_alive_config", Context.MODE_PRIVATE);
        prefs.edit().putBoolean("location_keepalive_enabled", enabled).apply();
    }

    /**
     * 更新通知显示定位保活状态
     */
    private void updateNotificationWithLocationStatus() {
        String title = getString(R.string.application_running);
        String content = getString(R.string.running);

        if (enableLocationKeepAlive) {
            content = content + " · 定位保活中";
        }

        // 重新构建通知
        Notification notification = buildNotification(title, content, null, false);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, notification);
        }
    }
    /**
     * 检查是否有定位权限
     */
    public boolean hasLocationPermission() {
        return locationManagerHelper != null && locationManagerHelper.hasLocationPermission();
    }

    /**
     * 检查GPS是否开启
     */
    public boolean isGpsEnabled() {
        return locationManagerHelper != null && locationManagerHelper.isGpsEnabled();
    }

// ==========================================



    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        // 保存定位保活状态，以便下次启动时恢复
        saveLocationKeepAliveState(enableLocationKeepAlive);
        // ========== 新增：停止定位保活 ==========
        stopLocationKeepAlive();
        // 释放唤醒锁
        releaseLocationWakeLock();
        stopScreenWakeTimer();
        stopNightWatch();
        // ====================================
        // ========== 新增：停止无声音乐 ==========
        stopSilentMusic();
        // ====================================
        super.onDestroy();
        Log.d(TAG, "前台服务已销毁");

        // 防频繁重启机制
        long currentTime = System.currentTimeMillis();
        if (currentTime - lastDestroyTime < RESTART_INTERVAL) {
            restartCount++;
            Log.w(TAG, "服务频繁被销毁，重启计数: " + restartCount);

            if (restartCount > MAX_RESTART_COUNT) {
                Log.e(TAG, "重启次数过多，停止自动重启");
                return;
            }
        } else {
            restartCount = 0;
        }
        lastDestroyTime = currentTime;

        if (KeepAliveHelper.isKeepAliveEnabled(this) || NightKeepAliveHelper.isEnabled(this)) {
            KeepAliveScheduler.scheduleServiceRestart(this, 800L);
            KeepAliveScheduler.scheduleServiceRestart(this, 3500L);
            mainHandler.postDelayed(() -> {
                try {
                    Intent restartIntent = new Intent(this, KeepAliveService.class);
                    restartIntent.putExtra("auto_keep_alive", true);
                    if (NightKeepAliveHelper.isEnabled(this) && NightKeepAliveHelper.isNightTime(this)) {
                        restartIntent.putExtra("from_night_keep_alive", true);
                        restartIntent.putExtra("title", getString(R.string.night_keep_alive_title));
                        restartIntent.putExtra("content", getString(R.string.night_keep_alive_content));
                    } else {
                        restartIntent.putExtra("title", getResources().getString(R.string.application_running));
                        restartIntent.putExtra("content", getResources().getString(R.string.runningtwo));
                    }

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(restartIntent);
                    } else {
                        startService(restartIntent);
                    }
                    Log.d(TAG, "服务已尝试重启");
                } catch (Exception e) {
                    Log.e(TAG, "重启服务失败: " + e.getMessage());
                }
            }, 1000);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        Log.d(TAG, "应用被划掉，准备重启服务并刷新保活链");

        KeepAliveScheduler.scheduleServiceRestart(this, 500L);
        KeepAliveScheduler.scheduleServiceRestart(this, 2000L);
        refreshKeepAliveChainsDebounced();

        super.onTaskRemoved(rootIntent);
    }

    /**
     * 重新设置闹钟（循环保活）
     */
    private void rescheduleAlarm() {
        refreshKeepAliveChainsDebounced();
    }

    private void handleStartNightKeepAlive(Intent intent) {
        String title = intent != null ? intent.getStringExtra("title") : null;
        String content = intent != null ? intent.getStringExtra("content") : null;
        String icon = intent != null ? intent.getStringExtra("icon") : null;
        int interval = intent != null ? intent.getIntExtra("alarm_interval", 0) : 0;
        int startHour = intent != null ? intent.getIntExtra("night_start_hour", -1) : -1;
        int endHour = intent != null ? intent.getIntExtra("night_end_hour", -1) : -1;
        NightKeepAliveHelper.startNightKeepAlive(this, title, content, icon, interval, startHour, endHour);
        startNightWatchIfNeeded();
    }

    private void startNightWatchIfNeeded() {
        stopNightWatch();
        if (!NightKeepAliveHelper.isEnabled(this)) {
            return;
        }
        nightWatchRunnable = new Runnable() {
            @Override
            public void run() {
                if (!NightKeepAliveHelper.isEnabled(KeepAliveService.this)) {
                    return;
                }
                NightKeepAliveHelper.refreshNightKeepAliveChain(KeepAliveService.this);
                KeepAliveScheduler.scheduleServiceRestart(KeepAliveService.this, 3000L);
                mainHandler.postDelayed(this, NightKeepAliveHelper.getNightWatchIntervalMs());
            }
        };
        mainHandler.postDelayed(nightWatchRunnable, NightKeepAliveHelper.getNightWatchIntervalMs());
        Log.d(TAG, "夜间保活巡检已启动");
    }

    private void stopNightWatch() {
        if (nightWatchRunnable != null && mainHandler != null) {
            mainHandler.removeCallbacks(nightWatchRunnable);
            nightWatchRunnable = null;
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "后台保活服务",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("保持应用在后台运行，降低被系统清理概率");
            channel.setShowBadge(false);
            channel.enableLights(false);
            channel.enableVibration(false);
            channel.setSound(null, null);
            channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);

            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(String title, String content,
                                           String iconName, boolean fromAlarm) {
        // 夜间模式：降低通知优先级
        int priority = fromAlarm ? NotificationCompat.PRIORITY_MIN
                : NotificationCompat.PRIORITY_LOW;

        PendingIntent contentIntent = createLaunchPendingIntent();
//        PendingIntent openPendingIntent = createLaunchPendingIntentForButton("open");
//        PendingIntent stopPendingIntent = createStopServicePendingIntent();

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(title != null ? title : this.getResources().getString(R.string.application_running))
                .setContentText(content != null ? content : this.getResources().getString(R.string.running))
                .setContentIntent(contentIntent)
                .setAutoCancel(false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(priority)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setVisibility(NotificationCompat.VISIBILITY_SECRET)
                .setShowWhen(false);
//                .addAction(android.R.drawable.ic_menu_send, this.getResources().getString(R.string.open), openPendingIntent)
//                .addAction(android.R.drawable.ic_menu_close_clear_cancel, this.getResources().getString(R.string.stop), stopPendingIntent);

        // 夜间模式静默
        if (fromAlarm) {
            builder.setSilent(true);
        }

        int iconResId = getNotificationIcon(iconName);
        builder.setSmallIcon(iconResId);

        return builder.build();
    }

    /**
     * 创建启动应用的 PendingIntent - 用于通知整体点击
     */
    private PendingIntent createLaunchPendingIntent() {
        return createLaunchPendingIntentInternal(0, null);
    }

    /**
     * 创建启动应用的 PendingIntent - 用于操作按钮
     */
    private PendingIntent createLaunchPendingIntentForButton(String action) {
        return createLaunchPendingIntentInternal(1, action);
    }

    /**
     * 内部方法：创建启动应用的 PendingIntent
     */
    private PendingIntent createLaunchPendingIntentInternal(int requestCode, String action) {
        Intent intent = null;

        try {
            PackageManager pm = getPackageManager();
            intent = pm.getLaunchIntentForPackage(getPackageName());

            if (intent != null) {
                intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);

                if (action != null) {
                    intent.putExtra("notification_action", action);
                    intent.putExtra("from_notification", true);
                }

                Log.d(TAG, "使用 PackageManager 获取启动意图，包名: " + getPackageName());
            }
        } catch (Exception e) {
            Log.w(TAG, "PackageManager 获取失败: " + e.getMessage());
        }

        if (intent == null) {
            try {
                intent = new Intent(Intent.ACTION_MAIN);
                intent.addCategory(Intent.CATEGORY_LAUNCHER);
                intent.setPackage(getPackageName());
                intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);

                if (action != null) {
                    intent.putExtra("notification_action", action);
                    intent.putExtra("from_notification", true);
                }

                Log.d(TAG, "使用通用 MAIN/LAUNCHER 意图");
            } catch (Exception e) {
                Log.w(TAG, "通用意图创建失败: " + e.getMessage());
            }
        }

        if (intent == null) {
            Log.e(TAG, "无法创建启动意图");
            intent = new Intent();
        }

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        return PendingIntent.getActivity(this, requestCode, intent, flags);
    }

    /**
     * 创建停止服务的 PendingIntent
     */
    private PendingIntent createStopServicePendingIntent() {
        Intent stopIntent = new Intent(this, KeepAliveService.class);
        stopIntent.setAction("ACTION_STOP_SERVICE");

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        return PendingIntent.getService(this, 2, stopIntent, flags);
    }

    private int getNotificationIcon(String iconName) {
        int defaultIcon = R.drawable.jakoblife_icon;

        if (iconName == null || iconName.isEmpty()) {
            try {
                int appIcon = getApplicationInfo().icon;
                if (appIcon != 0) return appIcon;
            } catch (Exception e) {
                Log.w(TAG, "获取应用图标失败");
            }
            return defaultIcon;
        }

        try {
            int resId = getResources().getIdentifier(iconName, "drawable", getPackageName());
            if (resId != 0) return resId;

            resId = getResources().getIdentifier(iconName, "mipmap", getPackageName());
            if (resId != 0) return resId;

        } catch (Exception e) {
            Log.w(TAG, "获取自定义图标失败: " + e.getMessage());
        }

        return defaultIcon;
    }

    public static void updateNotification(Context context, String title, String content) {
        Intent intent = new Intent(context, KeepAliveService.class);
        intent.putExtra("title", title);
        intent.putExtra("content", content);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }
}
