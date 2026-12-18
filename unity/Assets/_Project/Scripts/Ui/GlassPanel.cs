using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>A frosted glass panel: rounded translucent fill with a thin bright rim.</summary>
    [RequireComponent(typeof(Image))]
    public sealed class GlassPanel : MonoBehaviour
    {
        public float radius = 28f;
        public Color fill = UiPalette.GlassFill;
        public Color edge = UiPalette.GlassEdge;

        void Awake()
        {
            var image = GetComponent<Image>();
            image.sprite = UiShapes.Rounded;
            image.type = Image.Type.Sliced;
            image.pixelsPerUnitMultiplier = UiShapes.BakedRadius / radius;
            image.color = fill;
            foreach (var o in GetComponents<Shadow>()) o.enabled = false;

            var rim = new GameObject("Rim", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            rim.GetComponent<LayoutElement>().ignoreLayout = true;
            rim.transform.SetParent(transform, false);
            rim.transform.SetAsFirstSibling();
            var ri = rim.GetComponent<Image>();
            ri.sprite = UiShapes.RoundedRing;
            ri.type = Image.Type.Sliced;
            ri.pixelsPerUnitMultiplier = UiShapes.BakedRadius / radius;
            ri.color = edge;
            ri.raycastTarget = false;
            var rt = ri.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = rt.offsetMax = Vector2.zero;
        }
    }
}
