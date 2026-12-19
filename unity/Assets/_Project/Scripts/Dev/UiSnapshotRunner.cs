using System;
using System.Collections;
using System.IO;
using System.Linq;
using SecretSanta.Api;
using SecretSanta.Auth;
using SecretSanta.Config;
using SecretSanta.Features;
using SecretSanta.Features.Lobby;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace SecretSanta.Dev
{
    /// <summary>
    /// UI review tool. Run a player build with <c>-uiSnapshots &lt;folder&gt;</c> and it walks through
    /// every screen on mocks (sign-in, empty lobby, lobby with a group, reveal, party), saves a PNG of
    /// each at phone, tablet, laptop and desktop sizes, and quits. Does nothing without the flag.
    /// Always uses the mock backend, whatever AwsConfigLocal says.
    /// </summary>
    public sealed class UiSnapshotRunner : MonoBehaviour
    {
        static readonly (string name, int w, int h)[] Sizes =
        {
            ("desktop", 1920, 1080),
            ("laptop", 1366, 768),
            ("tablet", 1640, 2360),
            ("phone", 1170, 2532),
            ("phone-landscape", 2532, 1170),
        };

        string _folder;
        bool _hadMock, _hadBackground;

        /// <summary>Set by the editor menu Secret Santa > Dev > UI Snapshots (Play mode).</summary>
        public const string EditorFlag = "SecretSanta.UiSnapshots";

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Boot()
        {
            var args = Environment.GetCommandLineArgs();
            var i = Array.IndexOf(args, "-uiSnapshots");
            string folder = null;
            if (i >= 0) folder = i + 1 < args.Length ? args[i + 1] : Path.Combine(Application.dataPath, "../Snapshots");
#if UNITY_EDITOR
            if (folder == null && UnityEditor.SessionState.GetBool(EditorFlag, false))
            {
                UnityEditor.SessionState.SetBool(EditorFlag, false); // one run per menu click
                folder = Path.GetFullPath(Path.Combine(Application.dataPath, "../Snapshots"));
            }
#endif
            if (folder == null) return;

            var config = AwsConfigProvider.Current;
            var hadMock = config.useMockBackend;
            config.useMockBackend = true; // never touch a real backend from here (restored in OnDestroy)
            AuthSession.Clear();
            var hadBackground = Application.runInBackground;
            Application.runInBackground = true; // keep playing while the editor window isn't focused (restored in OnDestroy)
            var go = new GameObject("UiSnapshotRunner");
            DontDestroyOnLoad(go);
            var runner = go.AddComponent<UiSnapshotRunner>();
            runner._folder = folder;
            runner._hadMock = hadMock;
            runner._hadBackground = hadBackground;
        }

        IEnumerator Start()
        {
            Directory.CreateDirectory(_folder);
            Debug.Log("[Snapshots] Writing to " + _folder);
            yield return Settle(2.5f);
            yield return CaptureAll("1-signin");

            // sign in on mocks
            var email = "snapshot@example.com";
            var auth = Services.Auth;
            yield return Await(auth.SignUpAsync(email, "Snowflake#2026", "Chetan"));
            yield return Await(auth.ConfirmSignUpAsync(email, MockAuthService.MockCode));
            yield return Await(auth.SignInAsync(email, "Snowflake#2026"));

            SceneManager.LoadScene(LobbyScreen.SceneName);
            yield return Settle(3f);
            yield return CaptureAll("2-lobby-empty");

            var lobby = FindAnyObjectByType<LobbyScreen>();
            if (lobby != null)
            {
                lobby.joinIdInput.text = MockSecretSantaApi.DemoGroupId;
                lobby.joinButton.onClick.Invoke();
                yield return Settle(3.5f);
                yield return CaptureAll("3-lobby-group");
            }

            var groupsTask = Services.Api.MyGroupsAsync();
            yield return Await(groupsTask);
            GameContext.SelectedGroup = groupsTask.IsCompleted && !groupsTask.IsFaulted
                ? groupsTask.Result.FirstOrDefault()
                : null;

            SceneManager.LoadScene(SecretSanta.Features.Reveal.RevealScreen.SceneName);
            yield return Settle(3f);
            yield return CaptureAll("4-reveal");

            // unwrap: the match, plus the giftee's wishlist and gift ideas (#46)
            if (Services.Api is MockSecretSantaApi mockApi && GameContext.SelectedGroup != null)
                yield return Await(mockApi.TriggerMockRevealAsync(GameContext.SelectedGroup.id));
            var reveal = FindAnyObjectByType<SecretSanta.Features.Reveal.RevealScreen>();
            if (reveal != null && reveal.revealButton != null && reveal.revealButton.gameObject.activeInHierarchy)
            {
                reveal.revealButton.onClick.Invoke();
                yield return Settle(6f);
                if (reveal.giftIdeasButton != null && reveal.giftIdeasButton.gameObject.activeInHierarchy)
                {
                    reveal.giftIdeasButton.onClick.Invoke();
                    yield return Settle(2.5f);
                }
                yield return CaptureAll("4b-reveal-open");
            }

            SceneManager.LoadScene(SecretSanta.Features.Party.PartyScreen.SceneName);
            yield return Settle(3f);
            yield return CaptureAll("5-party");

            Debug.Log("[Snapshots] Done.");
#if UNITY_EDITOR
            UnityEditor.EditorApplication.isPlaying = false;
#else
            Application.Quit();
#endif
        }

        void OnDestroy()
        {
            // in the editor the config is an asset: put the real setting back
            var config = AwsConfigProvider.Current;
            if (config != null) config.useMockBackend = _hadMock;
            Application.runInBackground = _hadBackground;
            AuthSession.Clear();
        }

        static IEnumerator Settle(float seconds)
        {
            var end = Time.realtimeSinceStartup + seconds;
            while (Time.realtimeSinceStartup < end) yield return null;
        }

        static IEnumerator Await(System.Threading.Tasks.Task task)
        {
            var end = Time.realtimeSinceStartup + 10f;
            while (!task.IsCompleted && Time.realtimeSinceStartup < end) yield return null;
            if (task.IsFaulted) Debug.LogWarning("[Snapshots] " + task.Exception?.GetBaseException().Message);
        }

        IEnumerator CaptureAll(string screen)
        {
            foreach (var (name, w, h) in Sizes)
            {
                var cam = Camera.main;
                if (cam == null) { yield return null; continue; }
                var rt = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
                cam.targetTexture = rt;
                // let the canvas, layout groups and responsive components react to the new size
                yield return Settle(1.2f);
                yield return new WaitForEndOfFrame();

                var prev = RenderTexture.active;
                RenderTexture.active = rt;
                var tex = new Texture2D(w, h, TextureFormat.RGB24, false);
                tex.ReadPixels(new Rect(0, 0, w, h), 0, 0);
                tex.Apply();
                RenderTexture.active = prev;
                File.WriteAllBytes(Path.Combine(_folder, $"{screen}_{name}.png"), tex.EncodeToPNG());
                Destroy(tex);

                if (cam != null) cam.targetTexture = null;
                rt.Release();
                Destroy(rt);
                Debug.Log($"[Snapshots] {screen}_{name}.png");
            }
        }
    }
}
