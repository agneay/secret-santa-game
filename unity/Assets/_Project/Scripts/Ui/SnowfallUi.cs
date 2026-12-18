using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Two layers of falling snow: a fine, faint layer behind the card and a bigger, brighter
    /// layer in front of it. Some front flakes settle on any <see cref="SnowCap"/> they hit.
    /// </summary>
    public sealed class SnowfallUi : MonoBehaviour
    {
        /// <summary>Shared sideways drift (canvas units per second), so every snow effect agrees.</summary>
        public static float Wind { get; private set; }

        public int backCount = 80;
        public int frontCount = 48;
        [Range(0, 1)] public float landChance = 0.45f;

        struct Flake
        {
            public RectTransform Rect;
            public float Speed, SwayAmp, SwayFreq, Phase, Spin, Size;
            public bool Lander;
        }

        RectTransform _back, _front;
        Flake[] _backFlakes, _frontFlakes;

        void Start()
        {
            _back = IceFx.Layer(transform, "SnowBack");
            var backdrop = transform.Find("WinterWorkshopBackdrop");
            _back.SetSiblingIndex(backdrop != null ? backdrop.GetSiblingIndex() + 1 : 0);
            _front = IceFx.Layer(transform, "SnowFront");
            _front.SetAsLastSibling();

            _backFlakes = new Flake[backCount];
            _frontFlakes = new Flake[frontCount];
            for (var i = 0; i < backCount; i++) _backFlakes[i] = Create(_back, false, true);
            for (var i = 0; i < frontCount; i++) _frontFlakes[i] = Create(_front, true, true);
        }

        Flake Create(RectTransform layer, bool front, bool anywhere)
        {
            var crystal = front && Random.value < 0.3f;
            var image = IceFx.NewImage(layer, crystal ? WinterSprites.Snowflake : WinterSprites.SoftDot);
            var size = crystal ? Random.Range(16f, 28f) : front ? Random.Range(8f, 18f) : Random.Range(4f, 10f);
            image.rectTransform.sizeDelta = new Vector2(size, size);
            image.color = new Color(0.92f, 0.97f, 1f, front ? Random.Range(0.75f, 1f) : Random.Range(0.35f, 0.7f));
            var f = new Flake
            {
                Rect = image.rectTransform,
                Size = size,
                Speed = front ? Random.Range(55f, 120f) : Random.Range(28f, 60f),
                SwayAmp = Random.Range(10f, 34f),
                SwayFreq = Random.Range(0.6f, 1.6f),
                Phase = Random.value * 10f,
                Spin = crystal ? Random.Range(-60f, 60f) : 0f,
                Lander = front && Random.value < landChance
            };
            Respawn(ref f, layer, anywhere);
            return f;
        }

        static void Respawn(ref Flake f, RectTransform layer, bool anywhere)
        {
            var r = layer.rect;
            var y = anywhere ? Random.Range(r.yMin, r.yMax) : r.yMax + Random.Range(10f, 80f);
            f.Rect.anchoredPosition = new Vector2(Random.Range(r.xMin, r.xMax), y);
        }

        void Update()
        {
            if (_backFlakes == null) return;
            var on = UserPrefs.FallingSnow; // Account panel switch
            if (_back.gameObject.activeSelf != on)
            {
                _back.gameObject.SetActive(on);
                _front.gameObject.SetActive(on);
            }
            if (!on) return;
            var dt = Time.unscaledDeltaTime;
            var time = Time.unscaledTime;
            Wind = 14f + Mathf.Sin(time * 0.23f) * 12f;
            Step(_backFlakes, _back, dt, time, 0.6f);
            Step(_frontFlakes, _front, dt, time, 1f);
        }

        void Step(Flake[] flakes, RectTransform layer, float dt, float time, float windScale)
        {
            var r = layer.rect;
            for (var i = 0; i < flakes.Length; i++)
            {
                ref var f = ref flakes[i];
                var p = f.Rect.anchoredPosition;
                p.y -= f.Speed * dt;
                p.x += (Wind * windScale + Mathf.Sin(time * f.SwayFreq + f.Phase) * f.SwayAmp) * dt;
                if (p.x > r.xMax + 30f) p.x = r.xMin - 20f;
                else if (p.x < r.xMin - 30f) p.x = r.xMax + 20f;
                f.Rect.anchoredPosition = p;
                if (f.Spin != 0f) f.Rect.Rotate(0, 0, f.Spin * dt);

                if (p.y < r.yMin - 40f) { Respawn(ref f, layer, false); continue; }
                if (f.Lander && IceFx.LandOnSnow(f.Rect.position, f.Size * 0.22f)) Respawn(ref f, layer, false);
            }
        }
    }
}
