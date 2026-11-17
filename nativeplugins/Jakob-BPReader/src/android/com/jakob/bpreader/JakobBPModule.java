package com.jakob.bpreader;
import io.dcloud.feature.uniapp.common.UniModule;
import io.dcloud.feature.uniapp.annotation.UniJSMethod;
import io.dcloud.feature.uniapp.bridge.UniJSCallback;
import com.alibaba.fastjson.JSONObject;
import com.company.bpreadersdk.BpReader;
import android.content.Context;
import android.content.Intent;
import android.app.Activity;
import android.content.ContextWrapper;
import com.jakob.bpreader.live.LiveScanActivity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import java.io.*;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** Only compile against Uni runtime. Never bundle its classes inside this AAR. */
public final class JakobBPModule extends UniModule {
 private static final AtomicBoolean BUSY=new AtomicBoolean();
 private static final AtomicInteger LIVE_SEQUENCE=new AtomicInteger();
 private int liveCode;
 private UniJSCallback liveCallback;
 private String liveCaptureId,liveRequestId;
 private Activity liveHost;
 private final Handler main=new Handler(Looper.getMainLooper());
 private void emit(UniJSCallback cb,JSONObject value,boolean keep){if(cb!=null)main.post(()->{if(keep)cb.invokeAndKeepAlive(value);else cb.invoke(value);});}
 @UniJSMethod(uiThread=false) public void getVersion(JSONObject options,UniJSCallback callback){
  JSONObject r=new JSONObject();r.put("pluginVersion","1.2.2");r.put("sdkVersion","1.1.1");r.put("platform","android");r.put("nativeLiveScan",true);emit(callback,r,false);
 }
 @UniJSMethod(uiThread=true) public void startLiveScan(JSONObject options,UniJSCallback callback){
  if(callback==null)return;
  String id=UUID.randomUUID().toString(),request=options==null?null:options.getString("requestId");
  if(request!=null&&request.length()>128){emit(callback,error(id,null,"E_INPUT","requestId too long"),false);return;}
  Context context=mUniSDKInstance==null?null:mUniSDKInstance.getContext();
  for(int i=0;context instanceof ContextWrapper&&!(context instanceof Activity)&&i<10;i++)context=((ContextWrapper)context).getBaseContext();
  if(!(context instanceof Activity)||((Activity)context).isFinishing()){emit(callback,error(id,request,"E_CONTEXT","Foreground Activity unavailable"),false);return;}
  if(!BUSY.compareAndSet(false,true)){emit(callback,error(id,request,"E_BUSY","Recognition or scan task is running"),false);return;}
  liveCallback=callback;liveCaptureId=id;liveRequestId=request;liveHost=(Activity)context;liveCode=0x4000+(LIVE_SEQUENCE.getAndIncrement()&0x3fff);
  try{liveHost.startActivityForResult(new Intent(liveHost,LiveScanActivity.class).putExtra("captureId",id).putExtra("locale",options==null?null:options.getString("locale")),liveCode);}
  catch(Exception e){finishLive(error(id,request,"E_CAMERA",e.getMessage()));}
 }
 private void finishLive(JSONObject value){UniJSCallback cb=liveCallback;liveCallback=null;liveHost=null;liveCaptureId=null;liveRequestId=null;BUSY.set(false);emit(cb,value,false);}
 @UniJSMethod(uiThread=true) public void cancelLiveScan(JSONObject options,UniJSCallback callback){
  String request=options==null?null:options.getString("requestId");
  boolean cancelled=liveCallback!=null&&(request==null||request.equals(liveRequestId));
  if(cancelled){try{if(liveHost!=null)liveHost.finishActivity(liveCode);}catch(Exception ignored){}finishLive(error(liveCaptureId,liveRequestId,"E_CANCELLED","Scan cancelled"));}
  JSONObject result=new JSONObject();result.put("cancelled",cancelled);emit(callback,result,false);
 }
 @Override public void onActivityResult(int requestCode,int resultCode,Intent data){
  super.onActivityResult(requestCode,resultCode,data);
  if(requestCode!=liveCode||liveCallback==null)return;
  if(data!=null&&!liveCaptureId.equals(data.getStringExtra("captureId")))return;
  if(resultCode==Activity.RESULT_OK&&data!=null&&data.hasExtra(LiveScanActivity.EXTRA_RESULT)){
   try{JSONObject nativeResult=JSONObject.parseObject(data.getStringExtra(LiveScanActivity.EXTRA_RESULT));
    if(nativeResult==null||!"recognized".equals(nativeResult.getString("status")))throw new IOException("Invalid scan result");
    JSONObject response=base(liveCaptureId,liveRequestId,nativeResult);response.put("phase","complete");response.put("photoStatus","not_requested");response.put("scanMode","native_preview");finishLive(response);
   }catch(Exception e){finishLive(error(liveCaptureId,liveRequestId,"E_RESULT",e.getMessage()));}
  }else{String message=data==null?null:data.getStringExtra(LiveScanActivity.EXTRA_ERROR);finishLive(error(liveCaptureId,liveRequestId,message==null?"E_CANCELLED":"E_CAMERA",message==null?"Scan cancelled":message));}
 }
 @Override public void onActivityDestroy(){
  if(liveCallback!=null){try{if(liveHost!=null)liveHost.finishActivity(liveCode);}catch(Exception ignored){}finishLive(error(liveCaptureId,liveRequestId,"E_CANCELLED","Host Activity destroyed"));}
  super.onActivityDestroy();
 }
 @UniJSMethod(uiThread=false) public void recognize(JSONObject options,UniJSCallback callback){
  JSONObject args=options==null?new JSONObject():options;String id=UUID.randomUUID().toString(),request=args.getString("requestId");
  if(request!=null&&request.length()>128){emit(callback,error(id,null,"E_INPUT","requestId too long"),false);return;}
  if(!BUSY.compareAndSet(false,true)){emit(callback,error(id,request,"E_BUSY","Recognition or archive task is running"),false);return;}
  Bitmap bitmap=null;
  try{
   Context context=mUniSDKInstance==null?null:mUniSDKInstance.getContext();if(context==null)throw new IOException("APP context unavailable");context=context.getApplicationContext();
   String path=args.getString("imagePath");if(path==null||path.isEmpty())throw new IOException("imagePath required; use an absolute local path or content URI");
   byte[] bytes=readLocal(context,path);String ext=PluginStore.imageExtension(bytes);
   BitmapFactory.Options bounds=new BitmapFactory.Options();bounds.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);
   int w=bounds.outWidth,h=bounds.outHeight;if(w<8||h<8||(long)w*h>24000000L)throw new IOException("Invalid image dimensions; max 24 million pixels");
   int rotation=0;boolean mirrored=false;
   if("jpg".equals(ext)){ExifInterface exif=new ExifInterface(new ByteArrayInputStream(bytes));int orientation=exif.getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
    switch(orientation){case 2:mirrored=true;break;case 3:rotation=180;break;case 4:rotation=180;mirrored=true;break;case 5:rotation=90;mirrored=true;break;case 6:rotation=90;break;case 7:rotation=270;mirrored=true;break;case 8:rotation=270;break;default:break;}}
   if(args.containsKey("rotationClockwise"))rotation=args.getIntValue("rotationClockwise");if(args.containsKey("mirrored"))mirrored=args.getBooleanValue("mirrored");
   if(rotation!=0&&rotation!=90&&rotation!=180&&rotation!=270)throw new IOException("rotationClockwise must be 0/90/180/270");
   BitmapFactory.Options decode=new BitmapFactory.Options();decode.inPreferredConfig=Bitmap.Config.ARGB_8888;decode.inSampleSize=1;while(Math.max(w,h)/(decode.inSampleSize*2)>=900)decode.inSampleSize*=2;
   bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length,decode);if(bitmap==null)throw new IOException("Image decoding failed");
   JSONObject nativeResult=JSONObject.parseObject(BpReader.recognize(bitmap,rotation,mirrored));JSONObject source=new JSONObject();source.put("width",rotation%180==0?w:h);source.put("height",rotation%180==0?h:w);nativeResult.put("sourceSize",source);
   JSONObject response=base(id,request,nativeResult);boolean ok="recognized".equals(nativeResult.getString("status")),save=!args.containsKey("savePhoto")||args.getBooleanValue("savePhoto");
   response.put("phase","complete");response.put("photoStatus",ok?(save?"pending":"not_requested"):"not_attempted");
   if("error".equals(nativeResult.getString("status"))){response.put("errorCode","E_NATIVE");response.put("errorMessage",nativeResult.getString("error"));}
   if(!ok||!save){emit(callback,response,false);return;}
   response.put("phase","recognized");emit(callback,new JSONObject(response),true);
   // Readings callback is queued first; all archive I/O follows recognition.
   try{File folder=PluginStore.save(context,id,bytes,ext,nativeResult);response.put("photoStatus","saved");response.put("photoPath",new File(folder,"original."+ext).getAbsolutePath());response.put("recordPath",new File(folder,"record.json").getAbsolutePath());}
   catch(Exception e){response.put("photoStatus","failed");response.put("errorCode","E_ARCHIVE");response.put("errorMessage",e.getMessage());}
   response.put("phase","complete");emit(callback,response,false);
  }catch(Throwable e){emit(callback,error(id,request,"E_RECOGNIZE",e.getMessage()==null?e.getClass().getSimpleName():e.getMessage()),false);}
  finally{if(bitmap!=null)bitmap.recycle();BUSY.set(false);}
 }
 private static JSONObject base(String id,String request,JSONObject result){JSONObject r=new JSONObject();r.put("captureId",id);r.put("requestId",request);r.put("recognitionStatus",result.getString("status"));r.put("readings",result.get("readings"));r.put("unit",result.get("unit"));r.put("unitStatus",result.getString("unitStatus")==null?"unknown":result.getString("unitStatus"));r.put("unitSource",result.get("unitSource"));r.put("requiresConfirmation",true);r.put("photoPath",null);r.put("recordPath",null);r.put("errorCode",null);r.put("errorMessage",null);r.put("recognition",result);return r;}
 private static JSONObject error(String id,String request,String code,String message){JSONObject result=new JSONObject();result.put("status","error");JSONObject readings=new JSONObject();readings.put("systolic",null);readings.put("diastolic",null);readings.put("pulse",null);result.put("readings",readings);JSONObject r=base(id,request,result);r.put("phase","complete");r.put("photoStatus","not_attempted");r.put("errorCode",code);r.put("errorMessage",message);return r;}
 private static byte[] readLocal(Context c,String path)throws Exception{
  InputStream input;Uri uri=Uri.parse(path);
  if("content".equals(uri.getScheme()))input=c.getContentResolver().openInputStream(uri);
  else {if(uri.getScheme()!=null&&!"file".equals(uri.getScheme()))throw new IOException("Only local images supported");input=LocalImageFiles.open(uri.getScheme()==null?path:uri.getPath());}
  if(input==null)throw new IOException("Image unavailable");try(InputStream in=input;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] buf=new byte[65536];int n;while((n=in.read(buf))!=-1){if(out.size()+n>30*1024*1024)throw new IOException("Image exceeds 30MB");out.write(buf,0,n);}return out.toByteArray();}
 }
}
