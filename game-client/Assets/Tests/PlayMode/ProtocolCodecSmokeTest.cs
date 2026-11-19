using Legendary.Client.Network;
using Legendary.Protocol;
using NUnit.Framework;

public sealed class ProtocolCodecSmokeTest
{
    [Test]
    public void LoginRequestUsesThePublishedFrameContract()
    {
        LoginRequest request = new LoginRequest
        {
            AccountName = "unity-test",
            ClientVersion = "0.1.0"
        };

        byte[] frame = ProtocolCodec.Encode(GameMessageType.LoginRequest, 7, request);

        Assert.That(frame.Length, Is.EqualTo(14 + request.CalculateSize()));
        Assert.That(frame[0], Is.EqualTo(0x4C));
        Assert.That(frame[1], Is.EqualTo(0x47));
        Assert.That(frame[2], Is.EqualTo(1));
        Assert.That(frame[4], Is.EqualTo(0));
        Assert.That(frame[5], Is.EqualTo((byte)GameMessageType.LoginRequest));
    }
}
