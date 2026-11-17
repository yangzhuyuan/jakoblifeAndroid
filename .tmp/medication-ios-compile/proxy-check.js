
const { registerUTSInterface, initUTSProxyClass, initUTSProxyFunction, initUTSPackageName, initUTSIndexClassName, initUTSClassName } = uni
const name = 'jakobMedicationIos'
const moduleName = 'Jakob iOS 吃药提醒'
const moduleType = ''
const errMsg = ``
const is_uni_modules = true
const pkg = /*#__PURE__*/ initUTSPackageName(name, is_uni_modules)
const cls = /*#__PURE__*/ initUTSIndexClassName(name, is_uni_modules)



export const invokeMedicationIOS = /*#__PURE__*/ initUTSProxyFunction(false, { moduleName, moduleType, errMsg, main: true, package: pkg, class: cls, name: 'invokeMedicationIOSByJs', keepAlive: false, params: [{"name":"method","type":"string"},{"name":"payload","type":"string"},{"name":"callback","type":"UTSCallback"}], return: ""})
