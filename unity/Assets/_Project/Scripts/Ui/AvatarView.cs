using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Builds a round avatar of a fixed size. The preset pictures in Resources/Avatars are already
    /// round portraits that fill their square, so they're shown whole (preserve aspect, no mask)
    /// with a thin frosty ring around them. Without a picture it falls back to a coloured circle
    /// with initials.
    /// </summary>
    public static class AvatarView
    {
        public static readonly Color RingColour = new Color(0.86f, 0.95f, 1f, 0.55f);
        public static readonly Color SelectedRing = new Color(1f, 0.82f, 0.36f, 1f);

        /// <summary>Returns the avatar root (fixed-size LayoutElement) and its ring, so callers can recolour it.</summary>
        public static (GameObject root, Image ring) Create(Transform parent, float size, Sprite sprite,
            Color fallbackColour, string fallbackText)
        {
            var root = new GameObject("Avatar", typeof(RectTransform), typeof(LayoutElement));
            root.transform.SetParent(parent, false);
            var rt = (RectTransform)root.transform;
            rt.sizeDelta = new Vector2(size, size);
            var le = root.GetComponent<LayoutElement>();
            le.minWidth = le.preferredWidth = size;
            le.minHeight = le.preferredHeight = size;
            le.flexibleWidth = le.flexibleHeight = 0f;

            if (sprite != null)
            {
                var pic = Child(root.transform, "Picture", 1.5f);
                pic.sprite = sprite;
                pic.type = Image.Type.Simple;
                pic.preserveAspect = true;
                pic.color = Color.white;
            }
            else
            {
                var disc = Child(root.transform, "Disc", 0f);
                disc.color = fallbackColour;
                var round = disc.gameObject.AddComponent<RoundedImage>(); // sets the rounded sprite itself
                round.radius = size * 0.5f;
                round.Apply();

                var go = new GameObject("Initial", typeof(RectTransform), typeof(Text));
                go.transform.SetParent(root.transform, false);
                var t = go.GetComponent<Text>();
                t.text = fallbackText;
                t.font = UiFonts.Display;
                t.fontSize = Mathf.RoundToInt(size * (fallbackText != null && fallbackText.Length > 1 ? 0.36f : 0.5f));
                t.color = Color.white;
                t.alignment = TextAnchor.MiddleCenter;
                t.horizontalOverflow = HorizontalWrapMode.Overflow;
                t.verticalOverflow = VerticalWrapMode.Overflow;
                t.raycastTarget = false;
                Fill(t.rectTransform, 0f);
            }

            var ring = Child(root.transform, "Ring", 0f);
            var r = ring.gameObject.AddComponent<RoundedImage>();
            r.ring = true;
            r.radius = size * 0.5f;
            r.Apply();
            ring.color = RingColour;
            return (root, ring);
        }

        static Image Child(Transform parent, string name, float inset)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            var image = go.GetComponent<Image>();
            image.raycastTarget = false;
            Fill(image.rectTransform, inset);
            return image;
        }

        static void Fill(RectTransform rt, float inset)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.offsetMin = new Vector2(inset, inset);
            rt.offsetMax = new Vector2(-inset, -inset);
        }
    }
}
