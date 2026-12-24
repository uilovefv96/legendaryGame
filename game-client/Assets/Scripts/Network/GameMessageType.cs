namespace Legendary.Client.Network
{
    /// <summary>
    /// TCP 消息头中的应用消息编号，必须与服务端 MessageType 保持一致。
    /// 编号一旦发布就不能复用，否则旧客户端会把消息解析成错误的业务类型。
    /// </summary>
    public enum GameMessageType : ushort
    {
        LoginRequest = 1,
        HeartbeatRequest = 2,
        MoveRequest = 3,
        LoginResponse = 4,
        HeartbeatResponse = 5,
        EnterSceneRequest = 6,
        EnterSceneResponse = 7,
        PlayerPositionSnapshot = 8,
        SceneSnapshot = 9,
        MoveResponse = 10,
        EntityRemovedEvent = 11,
        AttackRequest = 12,
        AttackResponse = 13,
        MonsterDamagedEvent = 14,
        MonsterRemovedEvent = 15,
        RewardEvent = 16,
        DungeonInput = 17,
        DungeonState = 18
    }
}
