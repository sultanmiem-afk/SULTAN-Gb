package com.sultanmiem.boy360;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

@CapacitorPlugin(name = "SafFolderPicker")
public class SafFolderPickerPlugin extends Plugin {
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "folderPicked");
    }

    @ActivityCallback
    public void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null) {
            call.reject("لم تصل نتيجة مستكشف الملفات.");
            return;
        }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null
                || result.getData().getData() == null) {
            call.reject("لم يتم اختيار مجلد.");
            return;
        }
        Uri treeUri = result.getData().getData();
        int flags = result.getData().getFlags()
                & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
        } catch (SecurityException ignored) { }

        String treeId = DocumentsContract.getTreeDocumentId(treeUri);
        String folderName = treeId.contains("/") ? treeId.substring(treeId.lastIndexOf('/') + 1) : treeId;
        if (folderName.isEmpty()) folderName = "360Boy Games";
        getContext().getSharedPreferences("360boy-library", 0).edit()
                .putString("tree_uri", treeUri.toString())
                .putString("folder_name", folderName)
                .apply();

        JSObject response = new JSObject();
        response.put("uri", treeUri.toString());
        response.put("name", folderName);
        try {
            response.put("games", listGames(treeUri));
            call.resolve(response);
        } catch (Exception error) {
            call.reject("تعذر قراءة محتويات المجلد.", error);
        }
    }

    @PluginMethod
    public void getSavedFolder(PluginCall call) {
        android.content.SharedPreferences prefs = getContext().getSharedPreferences("360boy-library", 0);
        String savedUri = prefs.getString("tree_uri", null);
        if (savedUri == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri treeUri = Uri.parse(savedUri);
        JSObject response = new JSObject();
        response.put("uri", savedUri);
        response.put("name", prefs.getString("folder_name", "360Boy Games"));
        try {
            response.put("games", listGames(treeUri));
            call.resolve(response);
        } catch (Exception error) {
            call.reject("تعذر استعادة مجلد الألعاب المحفوظ.", error);
        }
    }

    @PluginMethod
    public void setOrientation(PluginCall call) {
        String orientation = call.getString("orientation", "portrait");
        if (!"portrait".equals(orientation) && !"landscape".equals(orientation)) {
            call.reject("اتجاه الشاشة غير صالح.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            getActivity().setRequestedOrientation(
                    "landscape".equals(orientation)
                            ? ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                            : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            );
            call.resolve();
        });
    }

    private JSArray listGames(Uri treeUri) throws Exception {
        JSArray games = new JSArray();
        String treeId = DocumentsContract.getTreeDocumentId(treeUri);
        listGamesInDirectory(treeUri, treeId, games, 0);
        return games;
    }

    private void listGamesInDirectory(Uri treeUri, String directoryId, JSArray games, int depth) throws Exception {
        if (depth > 4) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, directoryId);
        String[] projection = {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE
        };
        try (Cursor cursor = getContext().getContentResolver().query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext()) {
                String name = cursor.getString(1);
                String documentId = cursor.getString(0);
                String mimeType = cursor.getString(2);
                if (name == null || documentId == null) continue;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mimeType)) {
                    listGamesInDirectory(treeUri, documentId, games, depth + 1);
                    continue;
                }
                if (!name.toLowerCase(java.util.Locale.ROOT).endsWith(".gb")) continue;
                Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
                JSObject game = new JSObject();
                game.put("name", name);
                game.put("uri", fileUri.toString());
                game.put("size", cursor.isNull(3) ? 0 : cursor.getLong(3));
                games.put(game);
            }
        }
    }

    @PluginMethod
    public void readGame(PluginCall call) {
        String uriValue = call.getString("uri");
        if (uriValue == null || !uriValue.startsWith("content://")) {
            call.reject("مسار اللعبة غير صالح.");
            return;
        }
        try (InputStream input = getContext().getContentResolver().openInputStream(Uri.parse(uriValue));
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            if (input == null) throw new IllegalStateException("تعذر فتح ملف اللعبة.");
            byte[] buffer = new byte[16384];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            JSObject response = new JSObject();
            response.put("base64", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
            call.resolve(response);
        } catch (Exception error) {
            call.reject("تعذر قراءة ملف اللعبة.", error);
        }
    }
}
