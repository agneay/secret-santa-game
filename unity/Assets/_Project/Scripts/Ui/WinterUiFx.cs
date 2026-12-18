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

    /// <summary>Shared helpers for the winter effects.</summary>
    public static class IceFx
    {
        /// <summary>A full-screen, non-interactive container under the canvas.</summary>
        public static RectTransform Layer(Transform canvas, string name, bool reuse = false)
        {
            if (reuse && canvas.Find(name) is RectTransform existing) return existing;
            var go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(canvas, false);
            var rt = (RectTransform)go.transform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = rt.offsetMax = Vector2.zero;
            return rt;
        }

        public static Image NewImage(Transform parent, Sprite sprite, string name = "Fx")
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            var image = go.GetComponent<Image>();
            image.sprite = sprite;
            image.raycastTarget = false;
            var rt = image.rectTransform;
            rt.anchorMin = rt.anchorMax = new Vector2(.5f, .5f);
            return image;
        }

        /// <summary>Lets a flake settle on the first snow cap it touches.</summary>
        public static bool LandOnSnow(Vector3 worldPos, float amount)
        {
            var caps = SnowCap.All;
            for (var i = 0; i < caps.Count; i++)
                if (caps[i].TryLand(worldPos, amount)) return true;
            return false;
        }

        public static Image Shard(RectTransform layer, Vector2 at, Vector2 velocity, float size, float life, float gravity)
        {
            var shards = WinterSprites.Shards;
            var image = NewImage(layer, shards[Random.Range(0, shards.Length)], "IceShard");
            image.rectTransform.sizeDelta = new Vector2(size, size);
            image.rectTransform.anchoredPosition = at;
            image.rectTransform.localRotation = Quaternion.Euler(0, 0, Random.Range(0f, 360f));
            image.color = Color.Lerp(new Color(0.8f, 0.96f, 1f, 0.95f), new Color(0.55f, 0.84f, 1f, 0.85f), Random.value);
            Particle(image, velocity, life, gravity, Random.Range(-720f, 720f));
            return image;
        }

        public static FxParticle Particle(Image image, Vector2 velocity, float life, float gravity, float spin,
            float drag = 0.6f, float scaleTo = 0.6f)
        {
            var p = image.gameObject.AddComponent<FxParticle>();
            p.velocity = velocity; p.life = life; p.gravity = gravity; p.spin = spin; p.drag = drag; p.scaleTo = scaleTo;
            return p;
        }
    }

    /// <summary>Fire-and-forget particle: ballistic motion, spin, fade, then destroys itself.</summary>
    public sealed class FxParticle : MonoBehaviour
    {
        public Vector2 velocity;
        public float life = 1f, gravity, spin, drag, scaleFrom = 1f, scaleTo = 0.6f;
        float _age, _alpha = -1f;
        RectTransform _rect;
        Image _image;

        void Awake()
        {
            _rect = (RectTransform)transform;
            _image = GetComponent<Image>();
        }

        void Update()
        {
            if (_alpha < 0f) _alpha = _image.color.a;
            var dt = Time.unscaledDeltaTime;
            _age += dt;
            velocity.y -= gravity * dt;
            velocity *= 1f / (1f + drag * dt);
            _rect.anchoredPosition += velocity * dt;
            _rect.Rotate(0, 0, spin * dt);
            var t = Mathf.Clamp01(_age / life);
            _rect.localScale = Vector3.one * Mathf.Lerp(scaleFrom, scaleTo, t);
            var c = _image.color; c.a = _alpha * Mathf.Clamp01((1f - t) / 0.45f); _image.color = c;
            if (_age >= life) Destroy(gameObject);
        }
    }
}
