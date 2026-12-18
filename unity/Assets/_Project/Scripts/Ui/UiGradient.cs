using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Vertical two-colour gradient for any UI graphic (Image or Text). The colours multiply the
    /// graphic's own colour, so a white Image shows the gradient exactly.
    /// </summary>
    [AddComponentMenu("UI/Effects/Secret Santa Gradient")]
    public sealed class UiGradient : BaseMeshEffect
    {
        public Color top = Color.white;
        public Color bottom = Color.white;

        static readonly List<UIVertex> Verts = new List<UIVertex>();

        public void Set(Color topColor, Color bottomColor)
        {
            top = topColor;
            bottom = bottomColor;
            if (graphic != null) graphic.SetVerticesDirty();
        }

        public override void ModifyMesh(VertexHelper vh)
        {
            if (!IsActive() || vh.currentVertCount == 0) return;
            Verts.Clear();
            vh.GetUIVertexStream(Verts);
            float min = float.MaxValue, max = float.MinValue;
            foreach (var v in Verts)
            {
                if (v.position.y < min) min = v.position.y;
                if (v.position.y > max) max = v.position.y;
            }
            var span = Mathf.Max(0.0001f, max - min);
            for (var i = 0; i < Verts.Count; i++)
            {
                var v = Verts[i];
                var c = Color.Lerp(bottom, top, (v.position.y - min) / span);
                v.color = (Color32)((Color)v.color * c);
                Verts[i] = v;
            }
            vh.Clear();
            vh.AddUIVertexTriangleStream(Verts);
        }
    }
}
