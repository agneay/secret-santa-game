using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Gentle floating motion (for titles and ornaments). Uses a child-safe localPosition offset.</summary>
    public sealed class FloatBob : MonoBehaviour
    {
        public float amplitude = 6f;
        public float speed = 1.1f;
        public float rotate = 0f;

        Vector3 _offset;
        float _phase;

        void Awake() => _phase = Random.value * 10f;

        void LateUpdate()
        {
            // undo last frame's offset first, so a layout group setting our position isn't fought
            transform.localPosition -= _offset;
            var t = Time.unscaledTime * speed + _phase;
            _offset = new Vector3(0f, Mathf.Sin(t) * amplitude, 0f);
            transform.localPosition += _offset;
            if (rotate != 0f) transform.localRotation = Quaternion.Euler(0, 0, Mathf.Sin(t * 0.7f) * rotate);
        }
    }
}
