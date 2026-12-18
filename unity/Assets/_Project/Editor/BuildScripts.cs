using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Player builds into unity/Builds/ (gitignored).
    /// Batch mode: -executeMethod SecretSanta.EditorTools.BuildScripts.BuildWebGL
    /// </summary>
    public static class BuildScripts
    {
        const string WebGLOutput = "Builds/WebGL";
        const string WindowsOutput = "Builds/Windows/SecretSanta.exe";
        const string AndroidOutput = "Builds/Android/SecretSanta.apk";

        [MenuItem("Secret Santa/Build/WebGL")]
        public static void BuildWebGL() => Build(BuildTarget.WebGL, WebGLOutput);

        [MenuItem("Secret Santa/Build/Windows")]
        public static void BuildWindows() => Build(BuildTarget.StandaloneWindows64, WindowsOutput);

        [MenuItem("Secret Santa/Build/Android APK")]
        public static void BuildAndroid() => Build(BuildTarget.Android, AndroidOutput);

        /// <summary>
        /// Rebuilds every scene, then a Windows player for UI review. Run it with
        /// <c>-uiSnapshots &lt;folder&gt;</c> to save screenshots of each screen at several sizes
        /// (see SecretSanta.Dev.UiSnapshotRunner). Batch mode:
        /// -executeMethod SecretSanta.EditorTools.BuildScripts.BuildSnapshotPlayer
        /// </summary>
        [MenuItem("Secret Santa/Build/UI Snapshot Player")]
        public static void BuildSnapshotPlayer()
        {
            LobbySceneBuilder.BuildAll();
            Build(BuildTarget.StandaloneWindows64, "Builds/Snapshots/SecretSanta.exe");
        }

        static void Build(BuildTarget target, string output)
        {
            var scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray();
            if (scenes.Length == 0)
            {
                LobbySceneBuilder.BuildAll();
                scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray();
            }

            var outDir = Path.GetDirectoryName(Path.GetFullPath(output)) ?? ".";
            if (target == BuildTarget.StandaloneWindows64 && Directory.Exists(outDir))
                Directory.Delete(outDir, true);
            Directory.CreateDirectory(outDir);
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = scenes,
                locationPathName = output,
                target = target,
                options = BuildOptions.None
            });

            var s = report.summary;
            Debug.Log($"[Build] {target}: {s.result}, {s.totalSize / (1024f * 1024f):0.0} MB, {s.totalErrors} errors → {output}");
            if (Application.isBatchMode && s.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }
    }
}
