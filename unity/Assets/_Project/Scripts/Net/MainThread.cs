using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

namespace SecretSanta.Net
{
    /// <summary>
    /// A hidden object that lives for the whole game. It runs work posted from other threads on
    /// the main thread, gives a Delay that works on WebGL (Task.Delay needs threads, WebGL has none),
    /// and raises Tick once per frame for keep-alive checks.
    /// </summary>
    public sealed class MainThread : MonoBehaviour
    {
        static MainThread _instance;
        static readonly ConcurrentQueue<Action> Posted = new ConcurrentQueue<Action>();
        static readonly List<(float due, TaskCompletionSource<bool> tcs)> Timers = new List<(float, TaskCompletionSource<bool>)>();

        /// <summary>Raised every frame on the main thread.</summary>
        public static event Action Tick;

        public static float Now => Time.realtimeSinceStartup;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            // Needed when "Enter Play Mode Options" skips the domain reload
            _instance = null;
            Tick = null;
            while (Posted.TryDequeue(out _)) { }
            Timers.Clear();
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Create()
        {
            if (_instance != null) return;
            var go = new GameObject("[MainThread]") { hideFlags = HideFlags.HideInHierarchy };
            DontDestroyOnLoad(go);
            _instance = go.AddComponent<MainThread>();
        }

        /// <summary>Runs the action on the main thread during the next frame. Safe from any thread.</summary>
        public static void Post(Action action)
        {
            if (action != null) Posted.Enqueue(action);
        }

        /// <summary>Completes after the given real-time seconds. Main thread only.</summary>
        public static Task Delay(float seconds)
        {
            var tcs = new TaskCompletionSource<bool>();
            Timers.Add((Now + Mathf.Max(0f, seconds), tcs));
            return tcs.Task;
        }

        void Update()
        {
            while (Posted.TryDequeue(out var action))
            {
                try { action(); }
                catch (Exception e) { Debug.LogException(e); }
            }

            if (Timers.Count > 0)
            {
                var now = Now;
                for (var i = Timers.Count - 1; i >= 0; i--)
                {
                    if (Timers[i].due > now) continue;
                    var tcs = Timers[i].tcs;
                    Timers.RemoveAt(i);
                    tcs.TrySetResult(true);
                }
            }

            try { Tick?.Invoke(); }
            catch (Exception e) { Debug.LogException(e); }
        }
    }
}
