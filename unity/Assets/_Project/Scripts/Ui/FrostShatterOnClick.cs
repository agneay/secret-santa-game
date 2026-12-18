using UnityEngine;
using UnityEngine.EventSystems;

namespace SecretSanta.Ui
{
    /// <summary>Small burst of ice shards from wherever the button was clicked.</summary>
    public sealed class FrostShatterOnClick : MonoBehaviour, IPointerClickHandler
    {
        public void OnPointerClick(PointerEventData e)
        {
            var canvas = GetComponentInParent<Canvas>();
            if (canvas == null) return;
            var root = canvas.rootCanvas.transform;
            var layer = IceFx.Layer(root, "IceFx", reuse: true);
            layer.SetAsLastSibling();
            if (!RectTransformUtility.ScreenPointToLocalPointInRectangle(layer, e.position, e.pressEventCamera, out var at)) return;
            for (var i = 0; i < 16; i++)
            {
                var dir = Random.insideUnitCircle.normalized;
                IceFx.Shard(layer, at + dir * 10f, dir * Random.Range(160f, 380f) + Vector2.up * 120f,
                    Random.Range(10f, 24f), Random.Range(0.45f, 0.75f), 900f);
            }
        }
    }
}
