using System.Collections.Generic;
using Legendary.Protocol;

namespace Legendary.Client.Scene
{
    /// <summary>
    /// 主线程维护的场景权威状态副本。
    ///
    /// <para>它只保存服务端已经确认的坐标和实体状态，不把本地预测结果当成最终状态。
    /// GameObject 表现层可以读取这个 Store，再自行做插值。</para>
    /// </summary>
    public sealed class SceneStateStore
    {
        private readonly Dictionary<string, PlayerPositionSnapshot> players =
            new Dictionary<string, PlayerPositionSnapshot>();
        private readonly Dictionary<string, MonsterSnapshot> monsters =
            new Dictionary<string, MonsterSnapshot>();

        public string SceneId { get; private set; }
        public string LocalPlayerId { get; private set; }
        public IReadOnlyDictionary<string, PlayerPositionSnapshot> Players { get { return players; } }
        public IReadOnlyDictionary<string, MonsterSnapshot> Monsters { get { return monsters; } }

        public void SetLocalPlayerId(string playerId)
        {
            if (string.IsNullOrEmpty(playerId))
            {
                throw new System.ArgumentException("playerId must not be empty", nameof(playerId));
            }
            LocalPlayerId = playerId;
        }

        public void ApplySnapshot(SceneSnapshot snapshot)
        {
            SceneId = snapshot.SceneId;
            players.Clear();
            monsters.Clear();
            foreach (PlayerPositionSnapshot player in snapshot.Players)
            {
                players[player.PlayerId] = player;
            }
            foreach (MonsterSnapshot monster in snapshot.Monsters)
            {
                monsters[monster.MonsterId] = monster;
            }
        }

        public void Clear()
        {
            SceneId = null;
            LocalPlayerId = null;
            players.Clear();
            monsters.Clear();
        }

        public void ApplyPlayerPosition(PlayerPositionSnapshot snapshot)
        {
            if (players.TryGetValue(snapshot.PlayerId, out PlayerPositionSnapshot current)
                && current.LastInputSequence >= snapshot.LastInputSequence)
            {
                // TCP 通常保证同一连接内有序，但响应和主动广播都可能更新同一个玩家；
                // 序号保护可以避免旧状态覆盖新状态，也方便以后接入重连或多路消息来源。
                return;
            }
            players[snapshot.PlayerId] = snapshot;
        }

        public void RemovePlayer(string playerId)
        {
            players.Remove(playerId);
        }

        public void ApplyMonsterDamage(MonsterDamagedEvent damage)
        {
            if (monsters.TryGetValue(damage.MonsterId, out MonsterSnapshot current))
            {
                monsters[damage.MonsterId] = new MonsterSnapshot
                {
                    MonsterId = current.MonsterId,
                    X = current.X,
                    Y = current.Y,
                    Health = damage.Health
                };
            }
        }

        public void RemoveMonster(string monsterId)
        {
            monsters.Remove(monsterId);
        }
    }
}
