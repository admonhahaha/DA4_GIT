import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage, DrawStroke, ParticipantInfo, PendingRequest } from '../types';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface UseWebRTCOptions {
  roomCode: string;
  userId: string;
  userName: string;
  passcode?: string;
  initialMicOn: boolean;
  initialCamOn: boolean;
  localStream: MediaStream | null;
  onExit: (reason?: string) => void;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
}

export function useWebRTC({
  roomCode,
  userId,
  userName,
  passcode,
  initialMicOn,
  initialCamOn,
  localStream,
  onExit,
}: UseWebRTCOptions) {
  const wsRef = useRef<WebSocket | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(localStream);
  localStreamRef.current = localStream;

  const [myPeerId, setMyPeerId] = useState<string>('');
  const [roomTitle, setRoomTitle] = useState<string>(roomCode);
  const [startedAtTs, setStartedAtTs] = useState<number>(Math.floor(Date.now() / 1000));
  const [isHost, setIsHost] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [waitingApproval, setWaitingApproval] = useState(false);
  const [peers, setPeers] = useState<ParticipantInfo[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingRequest[]>([]);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [whiteboardStrokes, setWhiteboardStrokes] = useState<DrawStroke[]>([]);

  const [micOn, setMicOn] = useState(initialMicOn);
  const [camOn, setCamOn] = useState(initialCamOn);
  const [handRaised, setHandRaised] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [screenPreviewStream, setScreenPreviewStream] = useState<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const sendWs = useCallback((payload: unknown) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const broadcastMediaState = useCallback(
    (next: { mic: boolean; cam: boolean; screen: boolean; hand: boolean }) => {
      sendWs({
        type: 'media_state',
        mic_on: next.mic,
        cam_on: next.cam,
        screen_sharing: next.screen,
        hand_raised: next.hand,
      });
    },
    [sendWs],
  );

  const createPeerConnection = useCallback(
    (targetPeerId: string, initiator: boolean) => {
      const existing = peersRef.current.get(targetPeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peersRef.current.set(targetPeerId, pc);

      const stream = localStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'signal',
            target_peer_id: targetPeerId,
            data: { candidate: event.candidate },
          });
        }
      };

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (remoteStream) {
          setRemoteStreams((prev) => ({ ...prev, [targetPeerId]: remoteStream }));
        }
      };

      if (initiator) {
        pc.onnegotiationneeded = async () => {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendWs({
              type: 'signal',
              target_peer_id: targetPeerId,
              data: { sdp: pc.localDescription },
            });
          } catch (err) {
            console.error('Offer error:', err);
          }
        };
      }

      return pc;
    },
    [sendWs],
  );

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/${roomCode}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    let myIdLocal = '';

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'join',
          user_id: userId,
          name: userName,
          mic_on: initialMicOn,
          cam_on: initialCamOn,
          passcode: passcode || undefined,
        }),
      );
    };

    ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data);

      switch (msg.type) {
        case 'waiting_approval':
          setWaitingApproval(true);
          if (msg.title) setRoomTitle(msg.title);
          break;

        case 'join_rejected':
          onExit(msg.reason || 'Yêu cầu tham gia bị từ chối');
          break;

        case 'joined':
          setWaitingApproval(false);
          myIdLocal = msg.peer_id;
          setMyPeerId(msg.peer_id);
          setRoomTitle(msg.room_title || roomCode);
          setIsHost(msg.is_host);
          setIsLocked(msg.is_locked);
          setRequireApproval(msg.require_approval);
          if (msg.started_at_ts) setStartedAtTs(msg.started_at_ts);
          setPeers(msg.peers || []);
          setMessages(msg.chat_history || []);
          setWhiteboardStrokes(msg.whiteboard_strokes || []);

          for (const p of (msg.peers || []) as ParticipantInfo[]) {
            const pc = createPeerConnection(p.peer_id, true);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            ws.send(
              JSON.stringify({
                type: 'signal',
                target_peer_id: p.peer_id,
                data: { sdp: pc.localDescription },
              }),
            );
          }
          break;

        case 'peer_joined':
          setPeers((prev) => [...prev, msg.peer]);
          createPeerConnection(msg.peer.peer_id, false);
          break;

        case 'peer_left':
          setPeers((prev) =>
            prev
              .filter((p) => p.peer_id !== msg.peer_id)
              .map((p) =>
                msg.new_host_peer_id && p.peer_id === msg.new_host_peer_id
                  ? { ...p, is_host: true }
                  : p,
              ),
          );
          if (msg.new_host_peer_id && msg.new_host_peer_id === myIdLocal) {
            setIsHost(true);
          }
          peersRef.current.get(msg.peer_id)?.close();
          peersRef.current.delete(msg.peer_id);
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[msg.peer_id];
            return next;
          });
          break;

        case 'signal': {
          const fromId: string = msg.from_peer_id;
          const pc = createPeerConnection(fromId, false);
          const data = msg.data;
          if (data.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            if (data.sdp.type === 'offer') {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              ws.send(
                JSON.stringify({
                  type: 'signal',
                  target_peer_id: fromId,
                  data: { sdp: pc.localDescription },
                }),
              );
            }
          } else if (data.candidate) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
            } catch (err) {
              console.error('ICE error:', err);
            }
          }
          break;
        }

        case 'chat':
          setMessages((prev) => [
            ...prev,
            {
              id: msg.id || `${Date.now()}-${Math.random()}`,
              sender_id: msg.sender_id,
              sender_name: msg.sender_name,
              content: msg.content,
              timestamp: msg.timestamp,
            },
          ]);
          break;

        case 'media_state':
          setPeers((prev) =>
            prev.map((p) =>
              p.peer_id === msg.peer_id
                ? {
                    ...p,
                    mic_on: msg.mic_on,
                    cam_on: msg.cam_on,
                    screen_sharing: msg.screen_sharing,
                    hand_raised: msg.hand_raised,
                  }
                : p,
            ),
          );
          break;

        case 'reaction': {
          const id = `${Date.now()}-${Math.random()}`;
          setReactions((prev) => [
            ...prev,
            { id, emoji: msg.emoji, senderName: msg.sender_name },
          ]);
          setTimeout(() => {
            setReactions((prev) => prev.filter((r) => r.id !== id));
          }, 1800);
          break;
        }

        case 'whiteboard_draw':
          setWhiteboardStrokes((prev) => [...prev, msg.stroke]);
          break;

        case 'whiteboard_clear':
          setWhiteboardStrokes([]);
          break;

        case 'join_request':
          setPendingRequests((prev) => [
            ...prev,
            { peer_id: msg.peer_id, user_id: msg.user_id, name: msg.name },
          ]);
          break;

        case 'room_settings_changed':
          setIsLocked(msg.is_locked);
          setRequireApproval(msg.require_approval);
          break;

        case 'host_changed':
          setIsHost(msg.new_host_peer_id === myIdLocal);
          setPeers((prev) =>
            prev.map((p) => ({ ...p, is_host: p.peer_id === msg.new_host_peer_id })),
          );
          break;

        case 'force_muted':
          localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = false));
          setMicOn(false);
          break;

        case 'hand_lowered':
          setHandRaised(false);
          break;

        case 'kicked':
          onExit(msg.reason || 'Bạn đã bị mời ra khỏi phòng');
          break;

        case 'meeting_ended':
          onExit(`Cuộc họp đã được kết thúc bởi ${msg.ended_by || 'Chủ phòng'}.`);
          break;
      }
    };

    return () => {
      ws.close();
      peersRef.current.forEach((pc) => pc.close());
      peersRef.current.clear();
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [roomCode, userId, userName, passcode, initialMicOn, initialCamOn, createPeerConnection, onExit]);

  const toggleMic = () => {
    const next = !micOn;
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
    broadcastMediaState({ mic: next, cam: camOn, screen: screenSharing, hand: handRaised });
  };

  const toggleCam = () => {
    const next = !camOn;
    localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
    broadcastMediaState({ mic: micOn, cam: next, screen: screenSharing, hand: handRaised });
  };

  const toggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    broadcastMediaState({ mic: micOn, cam: camOn, screen: screenSharing, hand: next });
  };

  const stopScreenShareInternal = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setScreenPreviewStream(null);
    const camTrack = localStreamRef.current?.getVideoTracks()[0];
    if (camTrack) {
      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        sender?.replaceTrack(camTrack);
      });
    }
    setScreenSharing(false);
    broadcastMediaState({ mic: micOn, cam: camOn, screen: false, hand: handRaised });
  }, [broadcastMediaState, camOn, handRaised, micOn]);

  const toggleScreenShare = async () => {
    if (screenSharing) {
      stopScreenShareInternal();
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      screenStreamRef.current = displayStream;
      setScreenPreviewStream(displayStream);
      const screenTrack = displayStream.getVideoTracks()[0];
      peersRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        sender?.replaceTrack(screenTrack);
      });
      screenTrack.onended = () => {
        stopScreenShareInternal();
      };
      setScreenSharing(true);
      broadcastMediaState({ mic: micOn, cam: camOn, screen: true, hand: handRaised });
    } catch (err) {
      console.error('Screen share cancelled:', err);
    }
  };

  const replaceLocalStreamTracks = (newStream: MediaStream) => {
    const audioTrack = newStream.getAudioTracks()[0];
    const videoTrack = newStream.getVideoTracks()[0];
    peersRef.current.forEach((pc) => {
      if (audioTrack) {
        const aSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        aSender?.replaceTrack(audioTrack);
      }
      if (videoTrack && !screenSharing) {
        const vSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        vSender?.replaceTrack(videoTrack);
      }
    });
  };

  const sendChat = (content: string) => {
    sendWs({ type: 'chat', content });
  };

  const sendReaction = (emoji: string) => {
    sendWs({ type: 'reaction', emoji });
  };

  const drawWhiteboard = (stroke: DrawStroke) => {
    setWhiteboardStrokes((prev) => [...prev, stroke]);
    sendWs({ type: 'whiteboard_draw', stroke });
  };

  const clearWhiteboard = () => {
    setWhiteboardStrokes([]);
    sendWs({ type: 'whiteboard_clear' });
  };

  const approvePeer = (peerId: string, approved: boolean) => {
    setPendingRequests((prev) => prev.filter((p) => p.peer_id !== peerId));
    sendWs({ type: 'approve_peer', peer_id: peerId, approved });
  };

  const approveAllPeers = () => {
    setPendingRequests([]);
    sendWs({ type: 'approve_all' });
  };

  const hostAction = (
    action:
      | 'mute'
      | 'mute_all'
      | 'lower_hand'
      | 'kick'
      | 'lock'
      | 'unlock'
      | 'toggle_approval'
      | 'promote_host'
      | 'end_meeting',
    targetPeerId?: string,
  ) => {
    sendWs({ type: 'host_action', action, target_peer_id: targetPeerId ?? null });
  };

  return {
    myPeerId,
    roomTitle,
    startedAtTs,
    isHost,
    isLocked,
    requireApproval,
    waitingApproval,
    peers,
    remoteStreams,
    messages,
    pendingRequests,
    reactions,
    whiteboardStrokes,
    micOn,
    camOn,
    handRaised,
    screenSharing,
    screenPreviewStream,
    toggleMic,
    toggleCam,
    toggleHand,
    toggleScreenShare,
    replaceLocalStreamTracks,
    sendChat,
    sendReaction,
    drawWhiteboard,
    clearWhiteboard,
    approvePeer,
    approveAllPeers,
    hostAction,
  };
}
