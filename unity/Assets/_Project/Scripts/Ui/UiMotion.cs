using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Entrance animation whenever the object is shown. <see cref="Mode.Self"/> fades and pops the
    /// object itself; <see cref="Mode.Stagger"/> leaves the object alone and fades its children in
    /// one after another (use it on panels whose parent card is animated by something else).
    /// Only alpha and scale are animated, so layout groups are never disturbed.
    /// </summary>
    public sealed class UiEntrance : MonoBehaviour
    {
        public enum Mode { Self, Stagger }

        public Mode mode = Mode.Stagger;
        public float delay = 0.05f;
        public float duration = 0.45f;
        public float stagger = 0.06f;
        public float fromScale = 0.94f;

        float _t;
        bool _done;
        CanvasGroup[] _groups;
        Transform[] _targets;

        void OnEnable()
        {
            _t = -delay;
            _done = false;
            if (mode == Mode.Self)
            {
                _targets = new[] { transform };
            }
            else
            {
                var list = new System.Collections.Generic.List<Transform>();
                foreach (Transform child in transform)
                {
                    var le = child.GetComponent<LayoutElement>();
                    if (le != null && le.ignoreLayout) continue;
                    list.Add(child);
                }
                _targets = list.ToArray();
            }

            _groups = new CanvasGroup[_targets.Length];
            for (var i = 0; i < _targets.Length; i++)
            {
                var g = _targets[i].GetComponent<CanvasGroup>();
                if (g == null) g = _targets[i].gameObject.AddComponent<CanvasGroup>();
                _groups[i] = g;
                g.alpha = 0f;
            }
            Step();
        }

        void OnDisable() => Finish();

        void Update()
        {
            if (_done) return;
            _t += Time.unscaledDeltaTime;
            if (!Step()) { Finish(); _done = true; }
        }

        /// <summary>Applies the animation at the current time. Returns false when every target is done.</summary>
        bool Step()
        {
            if (_targets == null) return false;
            var running = false;
            for (var i = 0; i < _targets.Length; i++)
            {
                if (_targets[i] == null) continue;
                var local = (_t - i * stagger) / duration;
                var p = Mathf.Clamp01(local);
                if (p < 1f) running = true;
                var e = 1f - Mathf.Pow(1f - p, 3f);                 // ease out cubic
                var back = EaseOutBack(p);
                _groups[i].alpha = e;
                var s = Mathf.LerpUnclamped(fromScale, 1f, back);
                // ButtonSkin owns its own scale; leave buttons alone
                if (_targets[i].GetComponent<ButtonSkin>() == null)
                    _targets[i].localScale = new Vector3(s, s, 1f);
            }
            return running;
        }

        void Finish()
        {
            if (_targets == null) return;
            for (var i = 0; i < _targets.Length; i++)
            {
                if (_targets[i] == null) continue;
                if (_groups[i] != null) _groups[i].alpha = 1f;
                if (_targets[i].GetComponent<ButtonSkin>() == null) _targets[i].localScale = Vector3.one;
            }
        }

        static float EaseOutBack(float t)
        {
            const float c1 = 1.4f, c3 = c1 + 1f;
            var u = t - 1f;
            return 1f + c3 * u * u * u + c1 * u * u;
        }
    }

    /// <summary>Gentle floating motion (for titles and ornaments). Uses a child-safe localPosition offset.</summary>
    public sealed class FloatBob : MonoBehaviour
    {
        public float amplitude = 6f;
        public float speed = 1.1f;
        public float rotate = 0f;

        Vector3 _offset;
        float _phase;

        void Awake() => _phase = Random.value * 10f;

        void LateUpdate()
        {
            // undo last frame's offset first, so a layout group setting our position isn't fought
            transform.localPosition -= _offset;
            var t = Time.unscaledTime * speed + _phase;
            _offset = new Vector3(0f, Mathf.Sin(t) * amplitude, 0f);
            transform.localPosition += _offset;
            if (rotate != 0f) transform.localRotation = Quaternion.Euler(0, 0, Mathf.Sin(t * 0.7f) * rotate);
        }
    }

    /// <summary>A slow heartbeat scale, for the one button that matters most on a screen.</summary>
    public sealed class Pulse : MonoBehaviour
    {
        public float amount = 0.035f;
        public float speed = 2.4f;

        RectTransform _inner;

        void Start()
        {
            // pulse the label and glow, not the button itself (ButtonSkin owns that scale)
            var text = GetComponentInChildren<Text>();
            if (text != null) _inner = text.rectTransform;
        }

        void Update()
        {
            if (_inner == null) return;
            var s = 1f + Mathf.Sin(Time.unscaledTime * speed) * amount * 2f;
            _inner.localScale = new Vector3(s, s, 1f);
        }
    }

    /// <summary>Gold title treatment: vertical gradient plus a soft glow halo that breathes.</summary>
    [RequireComponent(typeof(Text))]
    public sealed class TitleGlow : MonoBehaviour
    {
        Outline _halo;

        void Awake()
        {
            var g = GetComponent<UiGradient>();
            if (g == null) g = gameObject.AddComponent<UiGradient>();
            g.Set(new Color(1f, 0.95f, 0.72f), new Color(1f, 0.68f, 0.24f));
            _halo = gameObject.AddComponent<Outline>();
            _halo.useGraphicAlpha = true;
            var shadow = gameObject.AddComponent<Shadow>();
            shadow.effectColor = new Color(0.02f, 0.03f, 0.1f, 0.55f);
            shadow.effectDistance = new Vector2(0f, -4f);
        }

        void Update()
        {
            var a = 0.16f + 0.1f * Mathf.Sin(Time.unscaledTime * 1.6f);
            _halo.effectColor = new Color(1f, 0.78f, 0.35f, a);
            _halo.effectDistance = new Vector2(2.5f, -2.5f);
        }
    }

    /// <summary>A big crystal snowflake icon that turns slowly (the sprite is generated, so WebGL shows it).</summary>
    [RequireComponent(typeof(Image))]
    public sealed class SnowflakeIcon : MonoBehaviour
    {
        public float spin = 8f;

        void Awake()
        {
            var image = GetComponent<Image>();
            image.sprite = WinterSprites.Snowflake;
            image.preserveAspect = true;
            image.raycastTarget = false;
        }

        void Update() => transform.localRotation = Quaternion.Euler(0, 0, Time.unscaledTime * spin);
    }
}
