using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Turns a plain card Image into a clear pane of ice: a mostly transparent fill with a bright
    /// rim, a top sheen, frosted edges, a glint that sweeps across now and then, and a soft dark
    /// backplate behind it so text stays readable over the busy backdrop.
    /// Everything is created at runtime, so rebuilding the scene from code keeps working.
    /// </summary>
    [RequireComponent(typeof(Image))]
    public sealed class IceGlassCard : MonoBehaviour
    {
        public Color glassTint = new Color(0.86f, 0.96f, 1f, 1f);
        public Color backplateTint = new Color(0.01f, 0.05f, 0.12f, 0.5f);
        public Color frostTint = new Color(0.88f, 0.97f, 1f, 0.5f);
        [Tooltip("Seconds between glints.")] public float glintInterval = 5.5f;

        RectTransform _rect, _plate, _glint;
        Image _plateImage;
        CanvasGroup _group;
        float _glintClock;

        void Awake()
        {
            _rect = (RectTransform)transform;
            _group = GetComponent<CanvasGroup>();
            if (_group == null) _group = gameObject.AddComponent<CanvasGroup>();

            var image = GetComponent<Image>();
            image.sprite = WinterSprites.GlassPanel;
            image.type = Image.Type.Sliced;
            image.color = glassTint;
            foreach (var o in GetComponents<Outline>()) o.enabled = false; // the sprite has its own rim

            // Backplate: a sibling drawn just behind the card (children always draw on top).
            var plate = new GameObject("GlassBackplate", typeof(RectTransform), typeof(Image));
            plate.transform.SetParent(transform.parent, false);
            plate.transform.SetSiblingIndex(transform.GetSiblingIndex());
            _plate = (RectTransform)plate.transform;
            _plateImage = plate.GetComponent<Image>();
            _plateImage.sprite = WinterSprites.SoftPanel;
            _plateImage.type = Image.Type.Sliced;
            _plateImage.color = backplateTint;
            _plateImage.raycastTarget = false;

            // Overlays inside the card, behind the content (first siblings, ignored by the layout).
            var frost = Overlay("GlassFrost", WinterSprites.EdgeFrost, frostTint);
            frost.transform.SetAsFirstSibling();
            var sheen = Overlay("GlassSheen", WinterSprites.Sheen, new Color(1, 1, 1, 0.2f));
            Inset(sheen.rectTransform, 3);
            sheen.transform.SetAsFirstSibling();

            var clip = new GameObject("GlintClip", typeof(RectTransform), typeof(RectMask2D), typeof(LayoutElement));
            clip.transform.SetParent(transform, false);
            clip.GetComponent<LayoutElement>().ignoreLayout = true;
            Inset((RectTransform)clip.transform, 6);
            clip.transform.SetSiblingIndex(2);
            var glint = new GameObject("Glint", typeof(RectTransform), typeof(Image));
            glint.transform.SetParent(clip.transform, false);
            var glintImage = glint.GetComponent<Image>();
            glintImage.sprite = WinterSprites.Streak;
            glintImage.color = new Color(1, 1, 1, 0.22f);
            glintImage.raycastTarget = false;
            _glint = (RectTransform)glint.transform;
            _glint.anchorMin = _glint.anchorMax = new Vector2(0, 0.5f);
            _glint.localRotation = Quaternion.Euler(0, 0, -24f);
            _glintClock = glintInterval * 0.4f;
        }

        void LateUpdate()
        {
            // Keep the backplate glued to the card, slightly larger and dropped for a shadow.
            _plate.anchorMin = _rect.anchorMin;
            _plate.anchorMax = _rect.anchorMax;
            _plate.pivot = _rect.pivot;
            _plate.sizeDelta = _rect.sizeDelta + new Vector2(44, 44);
            _plate.anchoredPosition = _rect.anchoredPosition + new Vector2(0, -12);
            _plate.localScale = _rect.localScale;
            _plate.localRotation = _rect.localRotation;
            var c = backplateTint;
            c.a *= _group.alpha;
            _plateImage.color = c;

            // Glint sweep
            _glintClock += Time.unscaledDeltaTime;
            var cycle = _glintClock % glintInterval;
            const float sweep = 1.3f;
            var w = _rect.rect.width;
            _glint.sizeDelta = new Vector2(110, _rect.rect.height * 1.8f);
            var t = Mathf.Clamp01(cycle / sweep);
            t = t * t * (3f - 2f * t);
            _glint.anchoredPosition = new Vector2(Mathf.Lerp(-160, w + 160, t), 0);
        }

        Image Overlay(string name, Sprite sprite, Color color)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            go.transform.SetParent(transform, false);
            go.GetComponent<LayoutElement>().ignoreLayout = true;
            var image = go.GetComponent<Image>();
            image.sprite = sprite;
            image.color = color;
            image.raycastTarget = false;
            Inset(image.rectTransform, 0);
            return image;
        }

        static void Inset(RectTransform rt, float inset)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.pivot = new Vector2(.5f, .5f);
            rt.offsetMin = new Vector2(inset, inset);
            rt.offsetMax = new Vector2(-inset, -inset);
        }
    }
}
