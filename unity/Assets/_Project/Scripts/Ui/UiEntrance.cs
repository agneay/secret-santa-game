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
}
