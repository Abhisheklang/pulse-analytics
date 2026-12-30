package works.usual.pulse

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class SecureStore(context: Context) {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getToken(): String? {
        try {
            val ciphertext = prefs.getString(KEY_TOKEN_CIPHER, null)
            val iv = prefs.getString(KEY_TOKEN_IV, null)
            if (ciphertext.isNullOrBlank() || iv.isNullOrBlank()) return null
            val key = getOrCreateKey()
            return decrypt(ciphertext, iv, key)
        } catch (e: Exception) {
            clearStoredToken()
            return null
        }
    }

    fun setToken(token: String?) {
        if (token.isNullOrBlank()) {
            clearStoredToken()
            return
        }
        try {
            val key = getOrCreateKey()
            val (ciphertext, iv) = encrypt(token, key)
            prefs.edit()
                .putString(KEY_TOKEN_CIPHER, ciphertext)
                .putString(KEY_TOKEN_IV, iv)
                .apply()
        } catch (e: Exception) {
            clearStoredToken()
        }
    }

    fun getServerUrl(): String? = prefs.getString(KEY_SERVER_URL, null)

    fun setServerUrl(value: String?) {
        if (value.isNullOrBlank()) {
            prefs.edit().remove(KEY_SERVER_URL).apply()
        } else {
            prefs.edit().putString(KEY_SERVER_URL, value.trim()).apply()
        }
    }

    fun getUsername(): String? = prefs.getString(KEY_USERNAME, null)

    fun setUsername(value: String?) {
        if (value.isNullOrBlank()) {
            prefs.edit().remove(KEY_USERNAME).apply()
        } else {
            prefs.edit().putString(KEY_USERNAME, value.trim()).apply()
        }
    }

    fun getSelectedWebsiteId(): String? = prefs.getString(KEY_SELECTED_WEBSITE_ID, null)

    fun setSelectedWebsiteId(value: String?) {
        if (value.isNullOrBlank()) {
            prefs.edit().remove(KEY_SELECTED_WEBSITE_ID).apply()
        } else {
            prefs.edit().putString(KEY_SELECTED_WEBSITE_ID, value.trim()).apply()
        }
    }

    fun clearAuth() {
        prefs.edit()
            .remove(KEY_TOKEN_CIPHER)
            .remove(KEY_TOKEN_IV)
            .remove(KEY_USERNAME)
            .apply()
    }

    private fun clearStoredToken() {
        prefs.edit()
            .remove(KEY_TOKEN_CIPHER)
            .remove(KEY_TOKEN_IV)
            .apply()
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore")
        keyStore.load(null)
        val existing = keyStore.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing
        val keyGenerator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            "AndroidKeyStore"
        )
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    private fun encrypt(plaintext: String, key: SecretKey): Pair<String, String> {
        val iv = ByteArray(IV_SIZE_BYTES).also { SecureRandom().nextBytes(it) }
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(TAG_SIZE_BITS, iv))
        val encrypted = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        return Pair(
            Base64.getEncoder().encodeToString(encrypted),
            Base64.getEncoder().encodeToString(iv)
        )
    }

    private fun decrypt(ciphertextBase64: String, ivBase64: String, key: SecretKey): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(
            Cipher.DECRYPT_MODE,
            key,
            GCMParameterSpec(TAG_SIZE_BITS, Base64.getDecoder().decode(ivBase64))
        )
        return String(
            cipher.doFinal(Base64.getDecoder().decode(ciphertextBase64)),
            Charsets.UTF_8
        )
    }

    companion object {
        private const val PREFS_NAME = "pulse_prefs"
        private const val KEY_ALIAS = "pulse_analytics_master_key"
        private const val KEY_TOKEN_CIPHER = "encrypted_token"
        private const val KEY_TOKEN_IV = "encrypted_token_iv"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_USERNAME = "username"
        private const val KEY_SELECTED_WEBSITE_ID = "selected_website_id"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_SIZE_BYTES = 12
        private const val TAG_SIZE_BITS = 128
    }
}
