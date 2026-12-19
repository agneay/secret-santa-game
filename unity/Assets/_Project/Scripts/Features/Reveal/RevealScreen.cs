using SecretSanta.Net.GraphQL;
using System.Threading.Tasks;
using System.Linq;
using System.Collections.Generic;
using System;
using System.Collections;
using SecretSanta.Analytics;
using SecretSanta.Api;
using SecretSanta.Auth;
using SecretSanta.Features.Lobby;
using SecretSanta.Features.Party;
using SecretSanta.Ui;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

namespace SecretSanta.Features.Reveal
{
    /// <summary>
    /// Reveal night screen: fetches myAssignment and myVoiceLine, plays the Polly clip,
    /// and transitions to the live unwrap Party scene.
    /// </summary>
    public sealed class RevealScreen : MonoBehaviour
    {
        public const string SceneName = "Reveal";

        [Header("UI")]
        public Text groupTitleText;
        public Text revealHeadingText;
        public Text receiverNameText;
        public Text voiceStatusText;
        public Text statusText;
        public Button revealButton;
        public Button replayVoiceButton;
        public Button joinPartyButton;
        public Button backToLobbyButton;
        public IceBurstTransition iceBurst;

        [Header("Your giftee (after the unwrap)")]
        public GameObject gifteePanel;
        public Text gifteeHeadingText;
        public Text gifteeWishlistText;
        public Button giftIdeasButton;
        public Text giftIdeasText;

        static readonly HashSet<string> UnwrappedGroupIds = new HashSet<string>();

        ISecretSantaApi _api;
        Group _group;
        Assignment _assignment;
        VoiceLine _voice;
        AudioSource _voiceSource;
        AudioClip _voiceClip;
        bool _revealed;

        void Awake()
        {
            _api = Services.Api;
            _group = GameContext.SelectedGroup;
            if (!AuthSession.IsSignedIn || _group == null)
            {
                SceneManager.LoadScene(LobbyScreen.SceneName);
                return;
            }

            _voiceSource = gameObject.AddComponent<AudioSource>();
            _voiceSource.playOnAwake = false;
            _voiceSource.spatialBlend = 0f;

            groupTitleText.text = _group.name;
            receiverNameText.text = "Your envelope is here. Open it to see who you're buying for!";
            voiceStatusText.text = "";
            statusText.text = "";

            revealButton.onClick.AddListener(OnUnwrap);
            if (giftIdeasButton != null) giftIdeasButton.onClick.AddListener(OnGiftIdeas);
            if (gifteePanel != null) gifteePanel.SetActive(false);
            replayVoiceButton.onClick.AddListener(PlayVoiceClip);
            joinPartyButton.onClick.AddListener(OnJoinParty);
            backToLobbyButton.onClick.AddListener(() => SnowSwirl.LoadScene(LobbyScreen.SceneName));

            replayVoiceButton.gameObject.SetActive(false);
            joinPartyButton.interactable = true;

            AnalyticsService.Track("reveal_opened", _group.id);

            if (UnwrappedGroupIds.Contains(_group.id))
                _ = LoadAlreadyUnwrappedAsync();
        }

        async Task LoadAlreadyUnwrappedAsync()
        {
            revealButton.interactable = false;
            statusText.text = "Refreshing your giftee's wishlist…";
            try
            {
                _assignment = await _api.MyAssignmentAsync(_group.id);
                if (this == null || _assignment == null) return;
                _revealed = true;
                revealHeadingText.text = "You drew…";
                receiverNameText.text = string.IsNullOrEmpty(_assignment.receiverName)
                    ? _assignment.receiverId
                    : _assignment.receiverName;
                revealButton.gameObject.SetActive(false);
                statusText.text = "That's who you're buying for. Shh, keep it secret! Now join everyone for the 60-second unwrapping race.";
                await ShowGifteeAsync();
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Reveal] refresh: " + e.Message);
                if (revealButton != null) revealButton.interactable = true;
            }
        }

        async void OnUnwrap()
        {
            if (_revealed) return;
            revealButton.interactable = false;
            statusText.text = "Opening your envelope…";
            try
            {
                _assignment = await _api.MyAssignmentAsync(_group.id);
                _voice = await _api.MyVoiceLineAsync(_group.id);

                if (_assignment == null)
                {
                    statusText.text = "Your envelope isn't ready yet. Ask the organiser to draw names first.";
                    revealButton.interactable = true;
                    return;
                }

                _revealed = true;
                UnwrappedGroupIds.Add(_group.id);
                Action showMatch = () =>
                {
                    revealHeadingText.text = "You drew…";
                    receiverNameText.text = string.IsNullOrEmpty(_assignment.receiverName)
                        ? _assignment.receiverId
                        : _assignment.receiverName;
                    revealButton.gameObject.SetActive(false);
                    _ = ShowGifteeAsync();
                    statusText.text = "That's who you're buying for. Shh, keep it secret! Now join everyone for the 60-second unwrapping race.";
                };

                // the snowflake swirl: spins in, grows to fill the screen, the match appears behind it
                SnowSwirl.Play(showMatch, () =>
                {
                    if (receiverNameText == null) return;
                    var pop = receiverNameText.gameObject.AddComponent<PopIn>();
                    pop.duration = 0.6f;
                    pop.sparkle = true;
                });

                if (_voice != null && !string.IsNullOrEmpty(_voice.url))
                {
                    voiceStatusText.text = "Loading Santa's voice line…";
                    StartCoroutine(LoadAndPlayVoice(_voice.url));
                }
                else
                {
                    voiceStatusText.text = _api.IsMock
                        ? $"Santa says (mock): \"Ho ho ho! You drew {(_assignment.receiverName ?? _assignment.receiverId)}!\""
                        : "Voice line unavailable.";
                }
            }
            catch (Exception e)
            {
                statusText.text = "Could not load reveal: " + e.Message;
                revealButton.interactable = true;
            }
        }

        // ---------- your giftee: wishlist and gift ideas (#46) ----------

        string GifteeName => string.IsNullOrEmpty(_assignment?.receiverName) ? "your giftee" : _assignment.receiverName;

        async Task ShowGifteeAsync()
        {
            if (gifteePanel == null || _assignment == null) return;
            gifteePanel.SetActive(true);
            if (gifteeHeadingText != null) gifteeHeadingText.text = $"What {GifteeName} is wishing for";
            if (gifteeWishlistText != null) gifteeWishlistText.text = "Opening their wishlist…";
            if (giftIdeasText != null) giftIdeasText.text = "";
            try
            {
                var wishlist = await _api.MyGifteeWishlistAsync(_group.id);
                if (this == null || gifteeWishlistText == null) return;
                var items = wishlist?.items ?? new List<string>();
                var locked = wishlist?.lockedCount ?? 0;
                if (items.Count == 0 && locked == 0)
                {
                    gifteeWishlistText.text = $"{GifteeName} hasn't written a wishlist yet. Gift ideas will be more general.";
                }
                else
                {
                    var lines = new List<string>(items.Count + locked + 2);
                    foreach (var item in items) lines.Add("• " + item);
                    for (int i = 0; i < locked; i++) lines.Add("• [Locked wish]");
                    lines.Add(UnlockHintText(wishlist?.unlockedBy, locked));
                    gifteeWishlistText.text = string.Join("\n", lines);
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Reveal] giftee wishlist: " + e.Message);
                if (gifteeWishlistText != null) gifteeWishlistText.text = "Couldn't open their wishlist right now.";
            }
        }

        static string UnlockHintText(string unlockedBy, int lockedCount)
        {
            if (lockedCount <= 0 || string.Equals(unlockedBy, "FASTEST", StringComparison.OrdinalIgnoreCase))
                return "You unlocked every wish!";
            if (string.Equals(unlockedBy, "PLAYED", StringComparison.OrdinalIgnoreCase))
                return "Win a round to unlock the rest!";
            return "Play the unwrapping race to unlock more!";
        }

        async void OnGiftIdeas()
        {
            if (giftIdeasButton == null) return;
            giftIdeasButton.interactable = false;
            if (giftIdeasText != null) giftIdeasText.text = "Asking for ideas…";
            try
            {
                var ideas = await _api.GiftIdeasAsync(_group.id);
                if (this == null || giftIdeasText == null) return;
                giftIdeasText.text = ideas.Count == 0
                    ? $"No ideas this time. {GifteeName} may not have a wishlist yet."
                    : "Gift ideas\n" + string.Join("\n", ideas.Select(i => "• " + i));
            }
            catch (ApiException e) when (e.ErrorType == "NotRevealed" || e.ErrorType == "NoAssignment")
            {
                if (giftIdeasText != null) giftIdeasText.text = e.Message; // these two are written for players
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Reveal] gift ideas: " + e.Message);
                if (giftIdeasText != null) giftIdeasText.text = "Couldn't get ideas right now. Try again in a moment.";
            }
            finally
            {
                if (this != null && giftIdeasButton != null) giftIdeasButton.interactable = true;
            }
        }

        IEnumerator LoadAndPlayVoice(string url)
        {
            using var req = UnityWebRequestMultimedia.GetAudioClip(url, AudioType.MPEG);
            yield return req.SendWebRequest();
            if (req.result != UnityWebRequest.Result.Success)
            {
                voiceStatusText.text = "Could not load voice clip: " + req.error;
                yield break;
            }
            _voiceClip = DownloadHandlerAudioClip.GetContent(req);
            replayVoiceButton.gameObject.SetActive(_voiceClip != null);
            PlayVoiceClip();
        }

        void PlayVoiceClip()
        {
            if (_voiceClip == null) return;
            _voiceSource.clip = _voiceClip;
            _voiceSource.Play();
            voiceStatusText.text = "Playing Santa's voice line…";
        }

        void OnJoinParty()
        {
            if (Application.CanStreamedLevelBeLoaded(PartyScreen.SceneName))
                SnowSwirl.LoadScene(PartyScreen.SceneName);
            else
                statusText.text = "Party scene isn't in Build Settings. Run Secret Santa > Rebuild All Scenes.";
        }
    }
}
