using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Gives an Image a smooth rounded-rectangle shape (or outline) at runtime.</summary>
    [RequireComponent(typeof(Image))]
    public sealed class RoundedImage : MonoBehaviour
    {
        public float radius = 22f;
        public bool ring;

        void Awake() => Apply();

        public void Apply()
        {
            var image = GetComponent<Image>();
            image.sprite = ring ? UiShapes.RoundedRing : UiShapes.Rounded;
            image.type = Image.Type.Sliced;
            image.fillCenter = true;
            image.pixelsPerUnitMultiplier = UiShapes.BakedRadius / Mathf.Max(2f, radius);
        }
    }
}
