const fs=require('node:fs');
const parser=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/@babel/parser');
// Only ar/es dictionary nodes are edited. Keep both existing dictionaries byte-for-byte.
const entries={
 '定位服务未开启':['خدمات الموقع غير مفعّلة','Los servicios de ubicación están desactivados'],
 '权限已获取':['تم منح الإذن','Permiso concedido'],
 '权限未获取':['لم يتم منح الإذن','Permiso no concedido'],
 '注册失败':['تعذّر التسجيل','Error de registro'],
 '加载失败，请稍后重试':['تعذّر التحميل، يرجى المحاولة لاحقًا','No se pudo cargar. Inténtelo de nuevo más tarde'],
 '请先关闭快捷监测模式':['يرجى إيقاف وضع المراقبة السريعة أولًا','Desactive primero el modo de seguimiento rápido'],
 '已达最大时段数量':['تم الوصول إلى الحد الأقصى للفترات الزمنية','Se ha alcanzado el número máximo de intervalos'],
 '正在发送配置，请稍后再试':['جارٍ إرسال الإعدادات، يرجى المحاولة لاحقًا','Enviando la configuración. Inténtelo más tarde'],
 '配置验证失败（时间重叠或无效）':['تعذّر التحقق من الإعدادات (الأوقات متداخلة أو غير صالحة)','Configuración no válida (horarios superpuestos o incorrectos)'],
 '最低':['الأدنى','Mínimo'],
 '生成时间':['وقت الإنشاء','Fecha y hora de generación'],
 '导出报告':['تصدير التقرير','Exportar informe'],
 '生成PDF':['إنشاء PDF','Generar PDF'],
 'PDF报告预览':['معاينة تقرير PDF','Vista previa del informe PDF'],
 '正在生成PDF...':['جارٍ إنشاء PDF...','Generando PDF...'],
 '生成报告中...':['جارٍ إنشاء التقرير...','Generando informe...'],
 '生成PDF中...':['جارٍ إنشاء PDF...','Generando PDF...'],
 '生成PDF失败':['تعذّر إنشاء PDF','No se pudo generar el PDF'],
 '未找到页面内容':['لم يتم العثور على محتوى الصفحة','No se encontró el contenido de la página'],
 '读取文件失败':['تعذّرت قراءة الملف','No se pudo leer el archivo'],
 '获取文件失败':['تعذّر الحصول على الملف','No se pudo obtener el archivo'],
 '解析响应失败':['تعذّر تحليل الاستجابة','No se pudo procesar la respuesta'],
 '上传失败':['تعذّر الرفع','Error al subir el archivo'],
 '24小时血压监测报告':['تقرير مراقبة ضغط الدم لمدة 24 ساعة','Informe de seguimiento de la presión arterial de 24 horas'],
 '24小时平均血压':['متوسط ضغط الدم خلال 24 ساعة','Presión arterial media de 24 horas'],
 '图片生成可能不完整，请重试':['قد تكون الصورة غير مكتملة، يرجى المحاولة مجددًا','La imagen podría estar incompleta. Inténtelo de nuevo'],
 '图片加载失败':['تعذّر تحميل الصورة','No se pudo cargar la imagen'],
 '血压报告':['تقرير ضغط الدم','Informe de presión arterial'],
 '开始下载':['بدء التنزيل','Iniciando descarga'],
 '保存中...':['جارٍ الحفظ...','Guardando...'],
 '已保存到相册':['تم الحفظ في ألبوم الصور','Guardado en el álbum'],
 '保存到相册失败':['تعذّر الحفظ في ألبوم الصور','No se pudo guardar en el álbum'],
 '图片处理失败':['تعذّرت معالجة الصورة','No se pudo procesar la imagen'],
 '图片已保存':['تم حفظ الصورة','Imagen guardada'],
 'H5端请使用下载功能保存PDF':['في نسخة الويب، استخدم التنزيل لحفظ ملف PDF','En la versión web, use la descarga para guardar el PDF'],
 '准备分享...':['جارٍ التحضير للمشاركة...','Preparando para compartir...'],
 '保存到本地':['حفظ على الجهاز','Guardar en el dispositivo'],
 '分享PDF':['مشاركة PDF','Compartir PDF'],
 '获取数据失败':['تعذّر الحصول على البيانات','No se pudieron obtener los datos'],
 '遥控测试功能只支持在手表上使用，请确认手表已连接':['وظيفة القياس عن بُعد متاحة للساعة فقط. يرجى التأكد من اتصال الساعة','La medición remota solo está disponible para el reloj. Compruebe que esté conectado'],
 '链接无效':['الرابط غير صالح','Enlace no válido'],
 '血压手表绑定问题':['مشكلات ربط ساعة قياس ضغط الدم','Problemas de vinculación del reloj de presión arterial'],
 '确定要删除这条详细记录吗？':['هل تريد حذف هذا السجل التفصيلي؟','¿Desea eliminar este registro detallado?'],
 '这里是使用帮助信息':['معلومات المساعدة حول الاستخدام','Información de ayuda de uso'],
 '删除失败':['تعذّر الحذف','No se pudo eliminar'],
 '设备型号':['طراز الجهاز','Modelo del dispositivo'],
 '设备sn':['الرقم التسلسلي للجهاز','Número de serie del dispositivo'],
 '平均脉搏':['متوسط النبض','Pulso medio'],
 '平均血氧':['متوسط تشبع الأكسجين','Saturación de oxígeno media'],
 '平均BMI':['متوسط مؤشر كتلة الجسم','IMC medio'],
 '报告提示月日':['{day}/{month}','{day}/{month}'],
 '服务协议1':['اتفاقية الخدمة','Términos de servicio'],
 '有效监测时间':['مدة المراقبة الفعلية','Duración efectiva del seguimiento'],
 '未设置':['غير محدد','Sin configurar']
};
const file='pages/api/language.js';let source=fs.readFileSync(file,'utf8');
const ast=parser.parse(source,{sourceType:'module'});
const root=ast.program.body.find(n=>n.type==='ExportDefaultDeclaration').declaration;
const edits=[];
for(const [index,lang] of ['ar','es'].entries()) {
 const node=root.properties.find(p=>(p.key.value||p.key.name)===lang).value;
 const additions=[];
 for(const [key,values] of Object.entries(entries)) {
  const value=JSON.stringify(values[index]);
  const prop=node.properties.find(p=>(p.key.value||p.key.name)===key);
  if(prop)edits.push({start:prop.value.start,end:prop.value.end,text:value});
  else additions.push('\t\t'+JSON.stringify(key)+': '+value);
 }
 edits.push({start:node.properties.at(-1).end,end:node.properties.at(-1).end,text:',\r\n'+additions.join(',\r\n')});
}
for(const e of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,e.start)+e.text+source.slice(e.end);
fs.writeFileSync(file,source);
console.log('Updated ar/es only: '+Object.keys(entries).length+' keys per locale (51 additions, 3 corrections).');
