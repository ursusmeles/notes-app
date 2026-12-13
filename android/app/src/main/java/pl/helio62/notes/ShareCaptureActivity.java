package pl.helio62.notes;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

public class ShareCaptureActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            if (savedInstanceState != null) return;
            Intent intent = getIntent();
            if (!Intent.ACTION_SEND.equals(intent.getAction()) || intent.getType() == null ||
                !intent.getType().startsWith("text/")) return;

            CharSequence shared = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            ClipData clip = intent.getClipData();
            if (shared == null && clip != null && clip.getItemCount() > 0) shared = clip.getItemAt(0).getText();
            if (shared == null || shared.toString().trim().isEmpty()) {
                Toast.makeText(this, NotesLanguagePlugin.message(this, R.string.capture_empty), Toast.LENGTH_SHORT).show();
                return;
            }
            CharSequence subject = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
            QuickCapturePlugin.enqueue(this, shared.toString(), subject == null ? null : subject.toString());
            startActivity(new Intent(this, MainActivity.class).setAction(QuickCapturePlugin.ACTION_PENDING));
        } catch (RuntimeException error) {
            Toast.makeText(this, NotesLanguagePlugin.message(this, R.string.capture_failed), Toast.LENGTH_SHORT).show();
        } finally {
            finish();
        }
    }
}
