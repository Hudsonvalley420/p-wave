package io.github.pwave;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;

import java.io.OutputStream;

/** Writes one file at a time into the Downloads folder. Needs no storage permission. */
final class Downloads {
    private final ContentResolver cr;
    private Uri uri;
    private OutputStream out;

    Downloads(ContentResolver cr) {
        this.cr = cr;
    }

    synchronized boolean start(String name, String type) {
        end(false);
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            // Android adds an extension when the type and the name disagree, so only pass on a real type.
            v.put(MediaStore.MediaColumns.MIME_TYPE, type != null && type.matches("[\\w.+-]+/[\\w.+-]+") ? type : "application/octet-stream");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            out = uri == null ? null : cr.openOutputStream(uri);
            if (out != null) return true;
        } catch (Exception e) {
            Log.e("P-Wave", "Could not start a file", e);
        }
        end(false);
        return false;
    }

    synchronized boolean write(byte[] b) {
        try {
            out.write(b);
            return true;
        } catch (Exception e) {
            Log.e("P-Wave", "Could not write", e);
            return false;
        }
    }

    /** Returns the name the file ended up with, or an empty string when nothing was saved. */
    synchronized String end(boolean keep) {
        Uri u = uri;
        OutputStream o = out;
        uri = null;
        out = null;
        if (u == null) return "";
        boolean ok = keep && o != null;
        try {
            if (o != null) o.close();
        } catch (Exception e) {
            ok = false;
        }
        try {
            if (!ok) {
                cr.delete(u, null, null);
                return "";
            }
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(u, v, null, null);
            try (Cursor c = cr.query(u, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
                return c != null && c.moveToFirst() ? c.getString(0) : "file";
            }
        } catch (Exception e) {
            Log.e("P-Wave", "Could not finish a file", e);
            return "";
        }
    }
}
