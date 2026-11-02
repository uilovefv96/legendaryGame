using System;
using System.Collections.Concurrent;
using UnityEngine;

namespace Legendary.Client.Network
{
    /// <summary>
    /// 把网络线程回调投递到 Unity 主线程。
    /// Unity 的 GameObject、Transform、Animator 和 UI API 不能在后台网络线程调用。
    /// </summary>
    public sealed class MainThreadDispatcher : MonoBehaviour
    {
        private static readonly ConcurrentQueue<Action> PendingActions = new ConcurrentQueue<Action>();

        public static void Post(Action action)
        {
            if (action == null) throw new ArgumentNullException(nameof(action));
            PendingActions.Enqueue(action);
        }

        private void Update()
        {
            while (PendingActions.TryDequeue(out Action action))
            {
                action();
            }
        }
    }
}
