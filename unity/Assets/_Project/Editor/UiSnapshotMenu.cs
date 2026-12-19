using UnityEditor;
using UnityEditor.SceneManagement;

namespace SecretSanta.EditorTools
{
    /// <summary>
    /// Secret Santa > Dev > UI Snapshots (Play mode): plays through every screen on the mock backend
    /// (sign-in, empty lobby, lobby with a group, reveal, party) and saves PNGs at desktop, laptop,
    /// tablet and phone sizes to unity/Snapshots/ (gitignored), then stops Play mode.
    /// </summary>
    public static class UiSnapshotMenu
    {
        [MenuItem("Secret Santa/Dev/UI Snapshots (Play mode)")]
        public static void Run()
        {
            if (EditorApplication.isPlaying) return;
            SessionState.SetBool(SecretSanta.Dev.UiSnapshotRunner.EditorFlag, true);
            EditorSceneManager.OpenScene(SignInSceneBuilder.ScenePath, OpenSceneMode.Single);
            EditorApplication.isPlaying = true;
        }
    }
}
