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
            ProcessPending();
        }

        /// <summary>
        /// 在 Unity 主线程消费网络线程投递的回调。
        /// </summary>
        public static void ProcessPending()
        {
            while (PendingActions.TryDequeue(out Action action))
            {
                try
                {
                    action();
                }
                catch (Exception exception)
                {
                    // 一条消息处理失败不能阻断同一帧后续消息；日志保留异常，便于定位协议或表现层错误。
                    Debug.LogException(exception);
                }
            }
        }
    }
}
