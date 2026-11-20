package com.dspchat.app;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;

@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {
    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Saving to Downloads requires Android 10 or newer");
            return;
        }
        String filename = call.getString("filename");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "application/zip");
        if (filename == null || filename.isEmpty() || data == null) {
            call.reject("filename and data are required");
            return;
        }

        Uri uri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                call.reject("Unable to create the download");
                return;
            }
            try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri)) {
                if (stream == null) {
                    throw new IllegalStateException("Unable to open the download");
                }
                stream.write(Base64.decode(data, Base64.DEFAULT));
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            getContext().getContentResolver().update(uri, values, null, null);
            JSObject result = new JSObject();
            result.put("name", filename);
            call.resolve(result);
        } catch (Exception error) {
            if (uri != null) {
                getContext().getContentResolver().delete(uri, null, null);
            }
            call.reject(error.getLocalizedMessage(), error);
        }
    }
}
