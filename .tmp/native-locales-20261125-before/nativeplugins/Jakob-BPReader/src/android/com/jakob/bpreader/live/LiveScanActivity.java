package com.jakob.bpreader.live;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Size;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.company.bpreadersdk.BpReader;

import org.json.JSONObject;

import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;

public final class LiveScanActivity extends Activity {
    public static final String EXTRA_RESULT="bpLiveResult";
    public static final String EXTRA_ERROR="bpLiveError";
    private static final int CAMERA_PERMISSION=41;
    private final AtomicBoolean analyzing=new AtomicBoolean(false);
    private TextureView preview;
    private TextView status;
    private LiveScanText messages;
    private HandlerThread cameraThread;
    private Handler cameraHandler;
    private HandlerThread analysisThread;
    private Handler analysisHandler;
    private volatile boolean active;
    private volatile int generation;
    private volatile int cameraEpoch;
    private volatile int afState;
    private ByteBuffer luma;
    private final FrameQuality quality = new FrameQuality();
    private CameraDevice camera;
    private CameraCaptureSession session;
    private ImageReader reader;
    private Surface previewSurface;
    private int focusMode=CaptureRequest.CONTROL_AF_MODE_OFF;
    private int sensorOrientation=90;
    private Size analysisSize=new Size(1280,720);
    private volatile boolean paused;
    private volatile boolean dialogOpen;
    private long lastAnalysis;
    private final LiveScanConsensus consensus = new LiveScanConsensus();

    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        messages=new LiveScanText(getIntent().getStringExtra("locale"),getResources().getConfiguration().getLocales().get(0).toLanguageTag());
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        setResult(RESULT_CANCELED,resultIntent());
        buildUi();
        if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)startCamera();
        else requestPermissions(new String[]{Manifest.permission.CAMERA},CAMERA_PERMISSION);
    }

    private void buildUi(){
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.BLACK);
        root.setFitsSystemWindows(true);
        preview=new TextureView(this);root.addView(preview,new FrameLayout.LayoutParams(-1,-1));
        root.addView(new GuideView(this),new FrameLayout.LayoutParams(-1,-1));

        // GuideView places the frame's top edge at 19% of the preview height.
        // Anchor all status messages just above that edge, with no bottom panel.
        LinearLayout overlay=new LinearLayout(this);
        overlay.setOrientation(LinearLayout.VERTICAL);
        FrameLayout hintArea=new FrameLayout(this);
        overlay.addView(hintArea,new LinearLayout.LayoutParams(-1,0,19));
        overlay.addView(new View(this),new LinearLayout.LayoutParams(-1,0,81));
        root.addView(overlay,new FrameLayout.LayoutParams(-1,-1));
        status=new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(16);
        status.setGravity(Gravity.CENTER);
        status.setShadowLayer(dp(2),0,dp(1),Color.BLACK);
        status.setText(messages.text("请将血压计屏幕完整放入绿色框内"));
        FrameLayout.LayoutParams hintParams=new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM);
        hintParams.leftMargin=dp(24);hintParams.rightMargin=dp(24);hintParams.bottomMargin=dp(12);
        hintArea.addView(status,hintParams);

        ImageButton close=new ImageButton(this);
        close.setImageResource(android.R.drawable.ic_menu_close_clear_cancel);
        close.setColorFilter(Color.WHITE);
        close.setPadding(dp(12),dp(12),dp(12),dp(12));
        close.setContentDescription(messages.text("取消扫描"));
        GradientDrawable closeBackground=new GradientDrawable();
        closeBackground.setShape(GradientDrawable.OVAL);
        closeBackground.setColor(0x80000000);
        close.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44FFFFFF),closeBackground,null));
        close.setOnClickListener(v->finish());
        FrameLayout.LayoutParams closeParams=new FrameLayout.LayoutParams(dp(48),dp(48),Gravity.TOP|Gravity.LEFT);
        closeParams.leftMargin=dp(12);closeParams.topMargin=dp(12);
        root.addView(close,closeParams);
        setContentView(root);
    }

    private void startCamera(){
        if(active)return;
        active=true;
        if(analysisThread==null){analysisThread=new HandlerThread("bp-recognition",android.os.Process.THREAD_PRIORITY_BACKGROUND);analysisThread.start();analysisHandler=new Handler(analysisThread.getLooper());}
        cameraThread=new HandlerThread("bp-camera");cameraThread.start();cameraHandler=new Handler(cameraThread.getLooper());
        preview.setSurfaceTextureListener(new TextureView.SurfaceTextureListener(){
            public void onSurfaceTextureAvailable(SurfaceTexture s,int w,int h){openBackCamera();}
            public void onSurfaceTextureSizeChanged(SurfaceTexture s,int w,int h){configureTransform();}
            public boolean onSurfaceTextureDestroyed(SurfaceTexture s){return true;}
            public void onSurfaceTextureUpdated(SurfaceTexture s){}
        });
        if(preview.isAvailable())openBackCamera();
    }

    private void openBackCamera(){
        if(!active)return;
        final int openedGeneration=cameraEpoch;
        try{
            CameraManager manager=(CameraManager)getSystemService(Context.CAMERA_SERVICE);String chosen=null;
            for(String id:manager.getCameraIdList()){
                CameraCharacteristics c=manager.getCameraCharacteristics(id);
                if(c.get(CameraCharacteristics.LENS_FACING)==CameraCharacteristics.LENS_FACING_BACK){chosen=id;Integer o=c.get(CameraCharacteristics.SENSOR_ORIENTATION);if(o!=null)sensorOrientation=o;int[] modes=c.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);if(modes!=null)for(int mode:modes)if(mode==CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)focusMode=mode;StreamConfigurationMap map=c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);if(map!=null)analysisSize=chooseCommonSize(map.getOutputSizes(android.graphics.ImageFormat.YUV_420_888),map.getOutputSizes(SurfaceTexture.class));break;}
            }
            if(chosen==null)throw new IllegalStateException(messages.text("未找到后置相机"));
            if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)return;
            manager.openCamera(chosen,new CameraDevice.StateCallback(){
                public void onOpened(CameraDevice c){if(!active||openedGeneration!=cameraEpoch){c.close();return;}camera=c;createSession();}
                public void onDisconnected(CameraDevice c){c.close();if(active&&openedGeneration==cameraEpoch)showError("相机已断开，请重试");}
                public void onError(CameraDevice c,int error){c.close();if(active&&openedGeneration==cameraEpoch)showError(messages.text("相机打开失败：")+error);}
            },cameraHandler);
        }catch(Exception e){showError(e.getMessage());}
    }

    private void createSession(){
        try{
            final int sessionEpoch=cameraEpoch;
            Size size=analysisSize;SurfaceTexture texture=preview.getSurfaceTexture();if(texture==null)return;texture.setDefaultBufferSize(size.getWidth(),size.getHeight());Surface surface=new Surface(texture);previewSurface=surface;runOnUiThread(this::configureTransform);
            reader=ImageReader.newInstance(size.getWidth(),size.getHeight(),android.graphics.ImageFormat.YUV_420_888,2);reader.setOnImageAvailableListener(this::onImage,cameraHandler);
            CaptureRequest.Builder request=camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);request.addTarget(surface);request.addTarget(reader.getSurface());request.set(CaptureRequest.CONTROL_AF_MODE,focusMode);
            camera.createCaptureSession(Arrays.asList(surface,reader.getSurface()),new CameraCaptureSession.StateCallback(){
                public void onConfigured(CameraCaptureSession s){if(!active||sessionEpoch!=cameraEpoch){s.close();return;}session=s;try{s.setRepeatingRequest(request.build(),new CameraCaptureSession.CaptureCallback(){
                    @Override public void onCaptureCompleted(CameraCaptureSession cs,CaptureRequest cr,TotalCaptureResult result){if(active&&sessionEpoch==cameraEpoch){Integer state=result.get(CaptureResult.CONTROL_AF_STATE);afState=state==null?0:state;}}
                },cameraHandler);}catch(Exception e){showError(e.getMessage());}}
                public void onConfigureFailed(CameraCaptureSession s){if(active&&sessionEpoch==cameraEpoch)showError("相机预览配置失败");}
            },cameraHandler);
        }catch(Exception e){showError(e.getMessage());}
    }

    private void onImage(ImageReader source){
        Image image;
        try{image=source.acquireLatestImage();}catch(IllegalStateException closed){return;}
        if(image==null)return;
        long now=SystemClock.elapsedRealtime();
        if(source!=reader||!active||paused||dialogOpen||now-lastAnalysis<180||!analyzing.compareAndSet(false,true)){image.close();return;}
        lastAnalysis=now;
        final long frameAt=SystemClock.elapsedRealtime();
        final int token=generation,width=image.getWidth(),height=image.getHeight(),rotation=cameraRotation();
        try{
            Image.Plane plane=image.getPlanes()[0];ByteBuffer y=plane.getBuffer();
            if(luma==null||luma.capacity()!=width*height)luma=ByteBuffer.allocateDirect(width*height);
            luma.clear();int base=y.position();
            for(int row=0;row<height;row++){y.limit(y.capacity());y.position(base+row*plane.getRowStride());y.limit(y.position()+width);luma.put(y);}
            luma.flip();
        }catch(Exception e){analyzing.set(false);image.close();return;}
        image.close(); // Never hold a camera buffer while native recognition runs.
        if(!analysisHandler.post(()->{
            try{
                if(!active||token!=generation||paused||dialogOpen)return;
                boolean focused=afState==CaptureResult.CONTROL_AF_STATE_PASSIVE_FOCUSED||afState==CaptureResult.CONTROL_AF_STATE_FOCUSED_LOCKED;
                boolean searching=afState==CaptureResult.CONTROL_AF_STATE_ACTIVE_SCAN||afState==CaptureResult.CONTROL_AF_STATE_PASSIVE_SCAN;
                FrameQuality.Check check=quality.inspect(luma,width,height,rotation,now,token);
                if(!LiveScanConsensus.canAnalyze(check.ready,check.message)){postNotice(token,check.message);return;}
                JSONObject result=new JSONObject(BpReader.recognizeLumaVideoRange(luma,width,height,width,rotation,false));
                boolean clear=quality.readingClear(luma,width,height,rotation,result.optJSONObject("regions"));
                // Keep stable focus as metadata; it must not block a clear recognized result.
                boolean focusConfirmed=focused&&!searching&&check.ready;
                long analyzedAt=SystemClock.elapsedRealtime();
                runOnUiThread(()->{if(active&&token==generation&&!paused&&!dialogOpen)handleResult(result,clear,focusConfirmed,frameAt,analyzedAt);});
            }catch(Exception e){postNotice(token,"请重新对准血压计屏幕");}
            finally{analyzing.set(false);}
        }))analyzing.set(false);
    }

    private void postNotice(int token,String message){runOnUiThread(()->{if(active&&token==generation&&!paused&&!dialogOpen){consensus.reset();status.setText(messages.text(message));}});}

    private void handleResult(JSONObject result,boolean clear,boolean focused,long frameAt,long analyzedAt){
        if(!"recognized".equals(result.optString("status"))){consensus.expire(analyzedAt);runOnUiThread(()->status.setText(messages.text("正在寻找清晰、稳定的读数…")));return;}
        JSONObject r=result.optJSONObject("readings");if(r==null)return;
        String key=r.optString("systolic")+"/"+r.optString("diastolic")+"/"+r.optString("pulse");
        int stableCount=consensus.record(key,clear,frameAt,analyzedAt);
        // Like the iOS plugin, return a recognized result without waiting for a second match.
        // Retain this Android build's existing clear-digit check before returning it.
        if(clear){
            status.setText(messages.text("已读取：")+key);
            dialogOpen=true;paused=true;generation++;vibrate();
            try{result.put("scanMode","native_preview");result.put("qualityGatePassed",true);result.put("focusConfirmed",focused);result.put("recognitionMatches",stableCount);}catch(Exception ignored){}
            setResult(RESULT_OK,resultIntent().putExtra(EXTRA_RESULT,result.toString()));finish();
        }else status.setText(messages.text("请保持稳定，正在复核：")+key);
    }

    private int cameraRotation(){int display=getWindowManager().getDefaultDisplay().getRotation();int degrees=display==Surface.ROTATION_90?90:display==Surface.ROTATION_180?180:display==Surface.ROTATION_270?270:0;return (sensorOrientation-degrees+360)%360;}
    private Size chooseCommonSize(Size[] yuv,Size[] texture){if(yuv==null||yuv.length==0)return new Size(1280,720);Size best=yuv[0];long bestScore=Long.MAX_VALUE;for(Size size:yuv){boolean common=false;if(texture!=null)for(Size candidate:texture)if(candidate.equals(size)){common=true;break;}if(!common)continue;long pixels=(long)size.getWidth()*size.getHeight();if(pixels>1920L*1080L)continue;long score=Math.abs(size.getWidth()-1280L)+Math.abs(size.getHeight()-720L);if(score<bestScore){best=size;bestScore=score;}}return best;}
    private void vibrate(){Vibrator v=(Vibrator)getSystemService(VIBRATOR_SERVICE);if(v!=null&&v.hasVibrator())v.vibrate(VibrationEffect.createOneShot(120,VibrationEffect.DEFAULT_AMPLITUDE));}
    private Intent resultIntent(){return new Intent().putExtra("captureId",getIntent().getStringExtra("captureId"));}
    private void showError(String message){runOnUiThread(()->{if(!isFinishing()){setResult(RESULT_CANCELED,resultIntent().putExtra(EXTRA_ERROR,message==null?"Camera unavailable":messages.text(message)));finish();}});}
    private void configureTransform(){
        int vw=preview.getWidth(),vh=preview.getHeight();if(vw==0||vh==0)return;
        int display=getWindowManager().getDefaultDisplay().getRotation();
        int degrees=display==Surface.ROTATION_90?90:display==Surface.ROTATION_180?180:display==Surface.ROTATION_270?270:0;
        // TextureView already applies sensor orientation. Rotate only for display orientation.
        // The raw ImageReader frames still use cameraRotation() for recognition above.
        float[] transform=PreviewTransform.calculate(vw,vh,analysisSize.getWidth(),analysisSize.getHeight(),sensorOrientation,degrees);
        Matrix matrix=new Matrix();
        matrix.setScale(transform[0],transform[1],vw/2f,vh/2f);
        matrix.postRotate(transform[2],vw/2f,vh/2f);
        preview.setTransform(matrix);
    }
    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}

    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==CAMERA_PERMISSION&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)startCamera();else showError("需要相机权限才能实时扫描");}
    @Override protected void onResume(){super.onResume();if(preview!=null&&checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)startCamera();}
    @Override protected void onPause(){active=false;generation++;cameraEpoch++;consensus.reset();afState=0;try{if(session!=null){session.close();session=null;}if(camera!=null){camera.close();camera=null;}if(reader!=null){reader.close();reader=null;}if(previewSurface!=null){previewSurface.release();previewSurface=null;}}finally{if(cameraThread!=null)cameraThread.quitSafely();}super.onPause();}
    @Override protected void onDestroy(){if(analysisThread!=null)analysisThread.quitSafely();super.onDestroy();}
}
