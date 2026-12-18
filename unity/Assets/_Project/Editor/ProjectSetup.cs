using SecretSanta.Config;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Keeps the project settings the repo relies on, and creates the config assets
    /// if they're missing. Runs after every script reload; safe to run again.
    /// </summary>
    [InitializeOnLoad]
    public static class ProjectSetup
    {
        public const string SharedConfigPath = "Assets/_Project/Config/Resources/AwsConfig.asset";
        public const string LocalConfigPath = "Assets/_Project/Config/Local/Resources/AwsConfigLocal.asset";

        static ProjectSetup()
        {
            EditorApplication.delayCall += () => Apply(verbose: false);
        }

        [MenuItem("Secret Santa/Apply Project Settings")]
        static void ApplyFromMenu() => Apply(verbose: true);

        [MenuItem("Secret Santa/Select Local AWS Config")]
        static void SelectLocalConfig()
        {
            EnsureConfigAssets();
            Selection.activeObject = AssetDatabase.LoadAssetAtPath<AwsConfig>(LocalConfigPath);
            EditorGUIUtility.PingObject(Selection.activeObject);
        }

        static void Apply(bool verbose)
        {
            // Text assets and visible .meta files so scenes and prefabs merge in Git
            if (EditorSettings.serializationMode != SerializationMode.ForceText)
                EditorSettings.serializationMode = SerializationMode.ForceText;
            if (VersionControlSettings.mode != "Visible Meta Files")
                VersionControlSettings.mode = "Visible Meta Files";

            if (PlayerSettings.productName != "Secret Santa")
                PlayerSettings.productName = "Secret Santa";

            // Must match Firebase Android app registration for SNS push notifications
            const string androidPackage = "com.secretsanta.game";
            if (PlayerSettings.GetApplicationIdentifier(NamedBuildTarget.Android) != androidPackage)
                PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.Android, androidPackage);

            // Smallest WebGL download; CloudFront serves Content-Encoding: br
            if (PlayerSettings.WebGL.compressionFormat != WebGLCompressionFormat.Brotli)
                PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Brotli;
            if (PlayerSettings.WebGL.decompressionFallback)
                PlayerSettings.WebGL.decompressionFallback = false;

            EnsureConfigAssets();
            EnsureAvatarSprites();

            if (verbose) Debug.Log("[Setup] Project settings applied.");
        }

        static void EnsureAvatarSprites()
        {
            const string folder = "Assets/_Project/Resources/Avatars";
            if (!AssetDatabase.IsValidFolder(folder)) return;
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { folder }))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                if (AssetImporter.GetAtPath(path) is TextureImporter ti && ti.textureType != TextureImporterType.Sprite)
                {
                    ti.textureType = TextureImporterType.Sprite;
                    ti.spriteImportMode = SpriteImportMode.Single;
                    ti.SaveAndReimport();
                }
            }
        }

        static void EnsureConfigAssets()
        {
            CreateConfigIfMissing(SharedConfigPath);
            CreateConfigIfMissing(LocalConfigPath);
        }

        static void CreateConfigIfMissing(string path)
        {
            if (AssetDatabase.LoadAssetAtPath<AwsConfig>(path) != null) return;
            EnsureFolder(System.IO.Path.GetDirectoryName(path).Replace('\\', '/'));
            var config = ScriptableObject.CreateInstance<AwsConfig>();
            AssetDatabase.CreateAsset(config, path);
            AssetDatabase.SaveAssets();
            Debug.Log($"[Setup] Created {path}");
        }

        public static void EnsureFolder(string folder)
        {
            if (AssetDatabase.IsValidFolder(folder)) return;
            var parent = System.IO.Path.GetDirectoryName(folder).Replace('\\', '/');
            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, System.IO.Path.GetFileName(folder));
        }
    }
}
