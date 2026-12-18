using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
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
}
