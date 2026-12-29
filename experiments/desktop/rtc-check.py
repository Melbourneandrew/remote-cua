"""Check receive-only WebRTC decoding in the relay network namespace."""
import asyncio
import re
import subprocess
from http.client import HTTPConnection
from aiortc import RTCPeerConnection, RTCSessionDescription, RTCConfiguration, RTCRtpReceiver


async def main():
    raw = subprocess.check_output(["screen-relay", "status", "--show-token"], text=True)
    token = re.search(r"^Token\s+(\S+)", raw, re.M)[1]
    pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    try:
        tr = pc.addTransceiver("video", direction="recvonly")
        tr.setCodecPreferences([c for c in RTCRtpReceiver.getCapabilities("video").codecs
                                if c.mimeType.lower()=="video/h264"])
        pc.createDataChannel("input")
        pc.createDataChannel("events")
        await pc.setLocalDescription(await pc.createOffer())
        connection=HTTPConnection("127.0.0.1",8080,timeout=15)
        connection.request("POST","/rtc?view=1",pc.localDescription.sdp.encode(),
                           {"Content-Type":"application/sdp","Authorization":"Bearer "+token})
        with connection.getresponse() as response:
            assert response.status in (200,201), response.status
            answer=response.read().decode()
        connection.close()
        await pc.setRemoteDescription(RTCSessionDescription(answer,"answer"))
        frame=await asyncio.wait_for(tr.receiver.track.recv(),15)
        print("Decoded RTC frame", frame.width, frame.height, pc.connectionState)
    finally:
        await pc.close()

asyncio.run(main())
