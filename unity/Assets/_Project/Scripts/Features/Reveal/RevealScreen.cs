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
            replayVoiceButton.onClick.AddListener(PlayVoiceClip);
            joinPartyButton.onClick.AddListener(OnJoinParty);
            backToLobbyButton.onClick.AddListener(() => SnowSwirl.LoadScene(LobbyScreen.SceneName));

            replayVoiceButton.gameObject.SetActive(false);
            joinPartyButton.interactable = true;

            AnalyticsService.Track("reveal_opened", _group.id);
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
                Action showMatch = () =>
                {
                    revealHeadingText.text = "You drew…";
                    receiverNameText.text = string.IsNullOrEmpty(_assignment.receiverName)
                        ? _assignment.receiverId
                        : _assignment.receiverName;
                    revealButton.gameObject.SetActive(false);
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
