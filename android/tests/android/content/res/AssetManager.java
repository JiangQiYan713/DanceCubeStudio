package android.content.res;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;

/** Desktop stand-in, so that LocalServer can be tested without Android. */
public class AssetManager {
    public InputStream open(String path) throws IOException {
        return new FileInputStream("android/assets/" + path);
    }
}
