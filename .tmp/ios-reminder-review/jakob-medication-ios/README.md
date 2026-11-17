# iOS 吃药提醒

此 UTS 插件只负责吃药提醒的 iOS 本地通知。页面、账号校验和服务器存储沿用 `MedicationReminder`，不会读取或修改扫描数据。Android 继续使用 `Jakob-MedicationReminder` AAR。

## 打包

使用支持 Swift 混编的 HBuilderX（4.25+，本项目检查使用 4.74）重新云打包 iOS App 或自定义基座。插件入口由 `pages/tabBar/main/Reminders/api/medicationNotifications.js` 在 App 中导入，并仅在 iOS 调用。原生 Swift 和 `Resources/jakob_medication_alarm.wav` 会随 UTS 编译产物上传，不需要另装第三方 SDK，也不需要配置 APNs 服务。仅更新 WGT 无法加入本次原生能力。

HBuilderX 的 [Swift 混编说明](https://uniapp.dcloud.net.cn/plugin/uts-plugin-hybrid.html) 和 [资源目录说明](https://uniapp.dcloud.net.cn/plugin/uts-for-ios.html#_3-3-依赖资源文件) 描述了编译和资源合并方式。

## 行为

- 使用 `UNCalendarNotificationTrigger` 按手机当地时间每天或每周重复；通知由 iOS 投递，不依赖后台 JS 定时器。
- 提示音支持系统默认、随插件附带的短铃声及静音。铃声为本项目生成的 2.4 秒 PCM WAV，可用 `python scripts/build_medication_ios_sound.py` 重建。试听通过即时本地通知播放同样的声音，前台不显示试听横幅。
- 首次启用请求通知和声音授权；权限关闭时显示提示并可打开 App 的系统设置。声音服从手机静音、音量、专注模式和系统通知设置，不使用紧急通知权限。
- 相同时间、声音的药品合并；每天重复只占一条待处理请求。为兼容系统容量，以整个 App 最多 64 条待处理通知为界，扣除其他功能的现有请求。超出时保留服务器设置、取消过期的吃药计划并显示明确提示，不能悄悄截断。
- 通知、缓存键、分组和请求标识均使用独立的 `jakob.medication` 前缀。删除、关闭、退出和切换账号只取消自己的通知，其他通知的 delegate 回调继续转发。

## 验证

Node 测试覆盖计划生成、星期映射、声音隔离、容量处理、页面提示及服务器隔离。HBuilderX 已验证 UTS 桥接生成、原生源码和声音资源打包，以及 Android/H5 的条件编译。Windows 环境未完成 Xcode 原生链接、IPA 安装和真机通知验证。

iPhone 打包后需验证：首次授权/拒绝后再开启、前台/后台/锁屏通知、三种声音、每周与每天重复、删除或关闭提醒、账号退出切换、修改手机时区，以及已有推送仍正常显示和响应点击。
