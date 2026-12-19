using System;
using System.Globalization;
using System.Text.RegularExpressions;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Gramophone-style music player docked on the side of the screen:
    /// spinning vinyl disc (click to change song), animated tonearm, track label, and a pause/play button.
    /// Audio lives on a persistent host so music continues seamlessly across scene changes.
    /// </summary>
    public sealed class GramophonePlayer : MonoBehaviour
    {
        const float DiscSize = 112f;
        const float SpinSpeed = -42f; // clockwise RPM-like visual spin

        static AudioSource _source;
        static AudioClip[] _tracks;
        static int _index;
        static bool _paused;
        static bool _started;
        static float _volume = 0.75f;

        RectTransform _discRect;
        RectTransform _armRect;
        Image _pauseIcon;
        Text _titleText;
        Text _subText;
        float _armAngle = 28f;
        float _discPop = 1f;

        void Start()
        {
            EnsureAudioHost();
            BuildUi();
            if (!_started && _tracks.Length > 0)
            {
                _started = true;
                PlayTrack(_index);
            }
            RefreshUi();
        }

        void Update()
        {
            if (_tracks == null || _tracks.Length == 0 || _source == null) return;

            // WebGL browsers block autoplay until the first user gesture; resume on first click.
            if (!_paused && !_source.isPlaying && Input.GetMouseButtonDown(0))
                _source.Play();

            // Auto-advance when the current track finishes naturally.
            if (!_paused && !_source.isPlaying && _source.clip != null && _source.time > 0f &&
                _source.time >= _source.clip.length - 0.15f)
            {
                NextTrack();
            }

            var playing = !_paused && _source.isPlaying;
            if (playing && _discRect != null)
                _discRect.Rotate(0f, 0f, SpinSpeed * Time.unscaledDeltaTime);

            _discPop = Mathf.Lerp(_discPop, 1f, 1f - Mathf.Exp(-14f * Time.unscaledDeltaTime));
            if (_discRect != null)
                _discRect.localScale = Vector3.one * _discPop;

            var targetArm = playing ? 0f : 28f;
            _armAngle = Mathf.Lerp(_armAngle, targetArm, 1f - Mathf.Exp(-10f * Time.unscaledDeltaTime));
            if (_armRect != null)
                _armRect.localRotation = Quaternion.Euler(0f, 0f, _armAngle);
        }

        static void EnsureAudioHost()
        {
            if (FindAnyObjectByType<AudioListener>() == null)
            {
                var cam = Camera.main;
                if (cam != null) cam.gameObject.AddComponent<AudioListener>();
            }
            if (_tracks == null)
            {
                _tracks = Resources.LoadAll<AudioClip>("Music");
                Array.Sort(_tracks, (a, b) => string.CompareOrdinal(a.name, b.name));
            }
            if (_source != null) return;

            var host = new GameObject("GramophoneAudioHost");
            DontDestroyOnLoad(host);
            if (FindAnyObjectByType<AudioListener>() == null)
                host.AddComponent<AudioListener>();
            _source = host.AddComponent<AudioSource>();
            _source.playOnAwake = false;
            _source.loop = false;
            _source.spatialBlend = 0f;
            _source.ignoreListenerPause = true;
            _source.volume = _volume;
        }

        void BuildUi()
        {
            var isLobby = FindAnyObjectByType<SecretSanta.Features.Lobby.LobbyScreen>() != null;

            // Everything sits in one bottom-left dock, so it can shrink on small screens
            var dockGo = new GameObject("GramophoneDock", typeof(RectTransform));
            dockGo.transform.SetParent(transform, false);
            var dock = (RectTransform)dockGo.transform;
            dock.anchorMin = dock.anchorMax = dock.pivot = Vector2.zero;
            dock.sizeDelta = isLobby ? new Vector2(400f, 90f) : new Vector2(400f, 190f);
            dock.anchoredPosition = Vector2.zero;
            if (!isLobby) dockGo.AddComponent<DockScaler>();

            if (!isLobby)
            {
                var plate = new GameObject("GramophoneBackplate", typeof(RectTransform), typeof(Image));
                plate.transform.SetParent(dock, false);
                var plateImg = plate.GetComponent<Image>();
                plateImg.sprite = WinterSprites.SoftPanel;
                plateImg.type = Image.Type.Sliced;
                plateImg.color = new Color(0.01f, 0.05f, 0.12f, 0.62f);
                plateImg.raycastTarget = false;
                var plateRect = (RectTransform)plate.transform;
                plateRect.anchorMin = plateRect.anchorMax = new Vector2(0f, 0f);
                plateRect.pivot = new Vector2(0f, 0f);
                plateRect.sizeDelta = new Vector2(364f, 156f);
                plateRect.anchoredPosition = new Vector2(18f, 18f);
            }

            var panel = new GameObject("GramophonePanel", typeof(RectTransform), typeof(Image));
            panel.transform.SetParent(dock, false);
            var panelImg = panel.GetComponent<Image>();
            panelImg.sprite = WinterSprites.GlassPanel;
            panelImg.type = Image.Type.Sliced;
            panelImg.color = new Color(0.84f, 0.95f, 1f, 0.95f);

            var panelRect = (RectTransform)panel.transform;
            panelRect.anchorMin = panelRect.anchorMax = new Vector2(0f, 0f);
            panelRect.pivot = new Vector2(0f, 0f);
            if (isLobby)
            {
                // Dock cleanly at the bottom-left beside StatusPanel
                panelRect.sizeDelta = new Vector2(356f, 64f);
                panelRect.anchoredPosition = new Vector2(24f, 8f);
            }
            else
            {
                panelRect.sizeDelta = new Vector2(344f, 148f);
                panelRect.anchoredPosition = new Vector2(28f, 28f);
            }

            // Disc button (click to change song)
            var discSize = isLobby ? 50f : DiscSize;
            var discGo = new GameObject("VinylDisc", typeof(RectTransform), typeof(Image), typeof(Button), typeof(ButtonPopAnimator));
            discGo.transform.SetParent(panel.transform, false);
            var discImg = discGo.GetComponent<Image>();
            discImg.sprite = WinterSprites.VinylDisc;
            discImg.preserveAspect = true;
            _discRect = discImg.rectTransform;
            _discRect.anchorMin = _discRect.anchorMax = new Vector2(0f, 0.5f);
            _discRect.pivot = new Vector2(0.5f, 0.5f);
            _discRect.sizeDelta = new Vector2(discSize, discSize);
            _discRect.anchoredPosition = new Vector2(isLobby ? 34f : 72f, 0f);
            discGo.GetComponent<Button>().onClick.AddListener(NextTrack);

            // Tonearm overlay (pivots from top-right of the disc)
            var armGo = new GameObject("Tonearm", typeof(RectTransform), typeof(Image));
            armGo.transform.SetParent(panel.transform, false);
            var armImg = armGo.GetComponent<Image>();
            armImg.sprite = WinterSprites.Tonearm;
            armImg.preserveAspect = true;
            armImg.raycastTarget = false;
            _armRect = armImg.rectTransform;
            _armRect.anchorMin = _armRect.anchorMax = new Vector2(0f, 0.5f);
            _armRect.pivot = new Vector2(0.72f, 0.86f);
            _armRect.sizeDelta = isLobby ? new Vector2(22f, 48f) : new Vector2(44f, 96f);
            _armRect.anchoredPosition = isLobby ? new Vector2(58f, 20f) : new Vector2(124f, 46f);

            // Track title & hint
            var font = UiFonts.Bold;
            _titleText = MakeText(panel.transform, "TrackTitle", font, isLobby ? 15 : 18, FontStyle.Bold, new Color(0.95f, 0.99f, 1f));
            _titleText.rectTransform.anchorMin = _titleText.rectTransform.anchorMax = new Vector2(0f, 1f);
            _titleText.rectTransform.pivot = new Vector2(0f, 1f);
            _titleText.rectTransform.anchoredPosition = isLobby ? new Vector2(70f, -8f) : new Vector2(142f, -14f);
            _titleText.rectTransform.sizeDelta = isLobby ? new Vector2(150f, 26f) : new Vector2(188f, 44f);
            _titleText.horizontalOverflow = HorizontalWrapMode.Overflow; // one line; MarqueeText scrolls it

            _subText = MakeText(panel.transform, "TrackHint", font, isLobby ? 12 : 14, FontStyle.Italic, new Color(0.78f, 0.92f, 0.98f, 0.9f));
            _subText.rectTransform.anchorMin = _subText.rectTransform.anchorMax = new Vector2(0f, 1f);
            _subText.rectTransform.pivot = new Vector2(0f, 1f);
            _subText.rectTransform.anchoredPosition = isLobby ? new Vector2(70f, -36f) : new Vector2(142f, -56f);
            _subText.rectTransform.sizeDelta = isLobby ? new Vector2(150f, 20f) : new Vector2(188f, 22f);

            // long song names glide inside their box instead of spilling out of the panel
            MarqueeText.Wrap(_titleText);
            MarqueeText.Wrap(_subText);

            // Pause / Play button
            var pauseGo = new GameObject("PauseButton", typeof(RectTransform), typeof(Image), typeof(Button), typeof(ButtonPopAnimator));
            pauseGo.transform.SetParent(panel.transform, false);
            var pauseBg = pauseGo.GetComponent<Image>();
            pauseBg.sprite = WinterSprites.GlassPanel;
            pauseBg.type = Image.Type.Sliced;
            pauseBg.color = new Color(0.12f, 0.55f, 0.45f, 0.95f);
            var pauseRect = (RectTransform)pauseGo.transform;
            pauseRect.anchorMin = pauseRect.anchorMax = new Vector2(0f, 0f);
            pauseRect.pivot = new Vector2(0f, 0f);
            pauseRect.sizeDelta = isLobby ? new Vector2(38f, 38f) : new Vector2(44f, 36f);
            pauseRect.anchoredPosition = isLobby ? new Vector2(226f, 13f) : new Vector2(142f, 14f);
            pauseGo.GetComponent<Button>().onClick.AddListener(TogglePause);

            var iconGo = new GameObject("Icon", typeof(RectTransform), typeof(Image));
            iconGo.transform.SetParent(pauseGo.transform, false);
            _pauseIcon = iconGo.GetComponent<Image>();
            _pauseIcon.preserveAspect = true;
            _pauseIcon.raycastTarget = false;
            var iconRect = _pauseIcon.rectTransform;
            iconRect.anchorMin = iconRect.anchorMax = new Vector2(0.5f, 0.5f);
            iconRect.sizeDelta = new Vector2(20f, 20f);

            // Next track button
            var nextGo = new GameObject("NextButton", typeof(RectTransform), typeof(Image), typeof(Button), typeof(ButtonPopAnimator));
            nextGo.transform.SetParent(panel.transform, false);
            var nextBg = nextGo.GetComponent<Image>();
            nextBg.sprite = WinterSprites.GlassPanel;
            nextBg.type = Image.Type.Sliced;
            nextBg.color = new Color(0.14f, 0.48f, 0.74f, 0.95f);
            var nextRect = (RectTransform)nextGo.transform;
            nextRect.anchorMin = nextRect.anchorMax = new Vector2(0f, 0f);
            nextRect.pivot = new Vector2(0f, 0f);
            nextRect.sizeDelta = isLobby ? new Vector2(78f, 38f) : new Vector2(124f, 36f);
            nextRect.anchoredPosition = isLobby ? new Vector2(270f, 13f) : new Vector2(194f, 14f);
            nextGo.GetComponent<Button>().onClick.AddListener(NextTrack);

            var nextTxt = MakeText(nextGo.transform, "Label", font, isLobby ? 14 : 15, FontStyle.Bold, Color.white);
            nextTxt.alignment = TextAnchor.MiddleCenter;
            nextTxt.text = isLobby ? "Next" : "Next Song";
            nextTxt.rectTransform.anchorMin = Vector2.zero;
            nextTxt.rectTransform.anchorMax = Vector2.one;
            nextTxt.rectTransform.offsetMin = nextTxt.rectTransform.offsetMax = Vector2.zero;

            if (!isLobby) BuildVolumeSlider(panel.transform);
        }

        void BuildVolumeSlider(Transform parent)
        {
            var go = new GameObject("VolumeSlider", typeof(RectTransform), typeof(Slider));
            go.transform.SetParent(parent, false);
            var rt = (RectTransform)go.transform;
            rt.anchorMin = rt.anchorMax = new Vector2(0f, 1f);
            rt.pivot = new Vector2(0f, 1f);
            rt.anchoredPosition = new Vector2(142f, -79f);
            rt.sizeDelta = new Vector2(176f, 16f);

            var bg = new GameObject("Background", typeof(RectTransform), typeof(Image));
            bg.transform.SetParent(go.transform, false);
            var bgImg = bg.GetComponent<Image>();
            bgImg.color = new Color(0.04f, 0.14f, 0.22f, 0.85f);
            var bgRt = (RectTransform)bg.transform;
            bgRt.anchorMin = new Vector2(0f, 0.25f);
            bgRt.anchorMax = new Vector2(1f, 0.75f);
            bgRt.offsetMin = bgRt.offsetMax = Vector2.zero;

            var fillArea = new GameObject("FillArea", typeof(RectTransform));
            fillArea.transform.SetParent(go.transform, false);
            var faRt = (RectTransform)fillArea.transform;
            faRt.anchorMin = new Vector2(0f, 0.25f);
            faRt.anchorMax = new Vector2(1f, 0.75f);
            faRt.offsetMin = new Vector2(2f, 0f);
            faRt.offsetMax = new Vector2(-2f, 0f);

            var fill = new GameObject("Fill", typeof(RectTransform), typeof(Image));
            fill.transform.SetParent(fillArea.transform, false);
            fill.GetComponent<Image>().color = new Color(0.32f, 0.84f, 0.88f, 0.95f);
            var fRt = (RectTransform)fill.transform;
            fRt.anchorMin = Vector2.zero;
            fRt.anchorMax = Vector2.one;
            fRt.offsetMin = fRt.offsetMax = Vector2.zero;

            var handleArea = new GameObject("HandleArea", typeof(RectTransform));
            handleArea.transform.SetParent(go.transform, false);
            var haRt = (RectTransform)handleArea.transform;
            haRt.anchorMin = Vector2.zero;
            haRt.anchorMax = Vector2.one;
            haRt.offsetMin = new Vector2(6f, 0f);
            haRt.offsetMax = new Vector2(-6f, 0f);

            var handle = new GameObject("Handle", typeof(RectTransform), typeof(Image));
            handle.transform.SetParent(handleArea.transform, false);
            var hImg = handle.GetComponent<Image>();
            hImg.sprite = WinterSprites.SoftDot;
            hImg.color = Color.white;
            var hRt = (RectTransform)handle.transform;
            hRt.sizeDelta = new Vector2(16f, 16f);

            var slider = go.GetComponent<Slider>();
            slider.fillRect = fRt;
            slider.handleRect = hRt;
            slider.targetGraphic = hImg;
            slider.minValue = 0f;
            slider.maxValue = 1f;
            slider.value = _volume;
            slider.onValueChanged.AddListener(v =>
            {
                _volume = v;
                if (_source != null) _source.volume = v;
            });
        }

        public void NextTrack()
        {
            if (_tracks == null || _tracks.Length == 0) return;
            _index = (_index + 1) % _tracks.Length;
            _paused = false;
            _discPop = 1.14f;
            PlayTrack(_index);
            RefreshUi();
        }

        public void TogglePause()
        {
            if (_source == null || _tracks == null || _tracks.Length == 0) return;
            _paused = !_paused;
            if (_paused)
                _source.Pause();
            else
            {
                if (_source.clip == null) PlayTrack(_index);
                else _source.UnPause();
                if (!_source.isPlaying) _source.Play();
            }
            RefreshUi();
        }

        void PlayTrack(int idx)
        {
            if (_source == null || _tracks == null || _tracks.Length == 0) return;
            _source.clip = _tracks[idx];
            _source.time = 0f;
            if (!_paused) _source.Play();
        }

        void RefreshUi()
        {
            if (_tracks == null || _tracks.Length == 0)
            {
                if (_titleText != null) _titleText.text = "No music found";
                if (_subText != null) _subText.text = "";
                return;
            }
            if (_titleText != null) _titleText.text = FormatTitle(_tracks[_index].name);
            if (_subText != null)
            {
                var state = _paused ? "Paused" : "Click disc to change";
                _subText.text = $"{_index + 1}/{_tracks.Length} · {state}";
            }
            if (_pauseIcon != null)
                _pauseIcon.sprite = _paused ? WinterSprites.PlayIcon : WinterSprites.PauseIcon;
        }

        static string FormatTitle(string raw)
        {
            // Filenames look like "artist-song-title-123456"
            var clean = Regex.Replace(raw, @"-\d+$", "");
            var dash = clean.IndexOf('-');
            if (dash > 0 && dash < clean.Length - 1) clean = clean.Substring(dash + 1);
            clean = clean.Replace('-', ' ').Replace('_', ' ');
            return CultureInfo.InvariantCulture.TextInfo.ToTitleCase(clean);
        }

        static Text MakeText(Transform parent, string name, Font font, int size, FontStyle style, Color color)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var t = go.GetComponent<Text>();
            t.font = style == FontStyle.Italic ? UiFonts.Italic : font;
            t.fontSize = size;
            t.fontStyle = FontStyle.Normal;
            t.color = color;
            t.raycastTarget = false;
            var s = go.AddComponent<Shadow>();
            s.effectColor = new Color(0.01f, 0.04f, 0.1f, 0.65f);
            s.effectDistance = new Vector2(1f, -1f);
            return t;
        }
    }
}
