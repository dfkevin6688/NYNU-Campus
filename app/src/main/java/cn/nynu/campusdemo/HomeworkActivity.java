package cn.nynu.campusdemo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

/** Reads student course and assignment lists in an isolated official-site WebView. */
public class HomeworkActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final LinkedHashMap<String,JSONObject> items = new LinkedHashMap<>();
    private WebView web;
    private TextView status;
    private String reader, course, starts;
    private JSONArray courses;
    private int position, previous, generation;
    private long deadline;
    private boolean done;

    private boolean allowed(String url) {
        Uri uri = Uri.parse(url);
        return "https".equals(uri.getScheme()) && uri.getHost()!=null && uri.getHost().endsWith(".chaoxing.com");
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        try (BufferedReader input = new BufferedReader(new InputStreamReader(getAssets().open("chaoxing-reader.js"),StandardCharsets.UTF_8))) {
            StringBuilder s=new StringBuilder();
            String line;
            while ((line=input.readLine())!=null) s.append(line).append('\n');
            reader=s.toString().trim();
        } catch(Exception ex){ finish(); return; }
        LinearLayout layout=new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        Button back=new Button(this); back.setText("返回"); back.setOnClickListener(v->finish());
        status=new TextView(this); status.setText("请在学习通官方页面登录");
        layout.addView(back);layout.addView(status);
        web=new WebView(this);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setSaveFormData(false);
        web.getSettings().setSavePassword(false);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setUserAgentString("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
                return req.isForMainFrame() && !allowed(req.getUrl().toString());
            }
            @Override public void onPageStarted(WebView v,String u,android.graphics.Bitmap i){generation++;handler.removeCallbacksAndMessages(null);}
            @Override public void onPageFinished(WebView v,String u){
                if(u.equals(v.getUrl()) && allowed(u)){deadline=SystemClock.elapsedRealtime()+45000;schedule();}
            }
        });
        layout.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(layout);
        open("https://i.chaoxing.com/");
    }
    private void open(String url) {
        if(!allowed(url)){fail("学习通链接无效");return;}
        generation++;
        handler.removeCallbacksAndMessages(null);
        web.loadUrl(url);
    }
    private void schedule(){
        handler.removeCallbacksAndMessages(null);
        if(!done && !isFinishing()) handler.postDelayed(this::read,300);
    }
    private void fail(String message){
        done=true;
        Toast.makeText(this,message,Toast.LENGTH_LONG).show();
        finish();
    }
    private void read(){
        if(done || isFinishing() || isDestroyed())return;
        int current=generation;
        web.evaluateJavascript(reader+"("+previous+")",raw->{
            if(done || current!=generation || isFinishing() || isDestroyed())return;
            try{
                JSONObject r=new JSONObject(raw);
                if(r.optBoolean("login")){status.setText("请在学习通官方页面登录");schedule();return;}
                if(r.has("error")){fail(r.getString("error"));return;}
                if(r.has("open")){open(r.getString("open"));return;}
                if(r.has("courses") && courses==null){courses=r.getJSONArray("courses");next();return;}
                if(r.has("pending") && courses!=null){
                    JSONArray rows=r.getJSONArray("pending");
                    for(int n=0;n<rows.length();n++){
                        JSONObject row=rows.getJSONObject(n);String key=course+"\n"+row.getString("key");
                        row.remove("key");row.put("course",course);row.put("starts", starts);items.put(key,row);
                    }
                    if(r.optBoolean("more")){
                        previous=r.getInt("index");deadline=SystemClock.elapsedRealtime()+45000;
                        web.evaluateJavascript("document.querySelector('#page .xl-nextPage:not(.xl-disabled)').click()",v->schedule());
                    }else next();
                    return;
                }
                if(SystemClock.elapsedRealtime()>deadline)fail("学习通列表未加载完整，已保留上次的作业");
                else schedule();
            }catch(Exception e){fail("暂时无法读取学习通列表，已保留上次的作业");}
        });
    }
    private void next() throws Exception {
        if(position==courses.length()){
            JSONObject result=new JSONObject().put("items",new JSONArray(items.values())).put("synced",System.currentTimeMillis());
            if(result.toString().getBytes(StandardCharsets.UTF_8).length>200000){fail("作业列表过大");return;}
            done=true; setResult(RESULT_OK,new Intent().putExtra("assignments",result.toString()));finish();return;
        }
        JSONObject c=courses.getJSONObject(position++);course=c.getString("name");starts=c.optString("starts");previous=0;
        status.setText("正在同步作业 "+position+" / "+courses.length()+" · "+course);
        open(c.getString("url"));
    }
    @Override public void onDestroy(){done=true;handler.removeCallbacksAndMessages(null);if(web!=null){web.stopLoading();web.destroy();}super.onDestroy();}
}
