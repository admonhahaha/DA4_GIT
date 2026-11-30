use std::sync::Arc;

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, State,
    },
    response::IntoResponse,
};
use chrono::Utc;
use futures_util::{SinkExt, StreamExt};
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

use crate::models::{ParticipantInfo, StoredChatMessage, WsMessage};
use crate::state::{AppState, PeerConnection, PendingPeer, RoomState};

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    Path(room_code): Path<String>,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, room_code, state))
}

async fn handle_socket(socket: WebSocket, room_code: String, state: AppState) {
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<WsMessage>();

    let send_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if let Ok(text) = serde_json::to_string(&msg) {
                if ws_sender.send(Message::Text(text)).await.is_err() {
                    break;
                }
            }
        }
    });

    let room_arc = if let Some(existing) = state.rooms.get(&room_code) {
        existing.clone()
    } else {
        let now = Utc::now();
        let new_room = Arc::new(RwLock::new(RoomState {
            room_code: room_code.clone(),
            title: format!("Phòng họp {}", room_code),
            host_id: String::new(),
            host_name: String::new(),
            passcode: None,
            is_locked: false,
            require_approval: false,
            created_at: now.to_rfc3339(),
            started_at_ts: now.timestamp(),
            max_participants: 1,
            participant_names: Vec::new(),
            peers: Default::default(),
            pending: Default::default(),
            chat_history: Vec::new(),
            whiteboard: Vec::new(),
        }));
        state.rooms.insert(room_code.clone(), new_room.clone());
        new_room
    };

    let peer_id = format!("p-{}", &Uuid::new_v4().to_string()[..8]);

    while let Some(Ok(Message::Text(text))) = ws_receiver.next().await {
        let Ok(msg) = serde_json::from_str::<WsMessage>(&text) else {
            let _ = tx.send(WsMessage::Error {
                message: "Thông điệp WebSocket không hợp lệ".to_string(),
            });
            continue;
        };

        match msg {
            WsMessage::Join {
                user_id,
                name,
                mic_on,
                cam_on,
                passcode,
            } => {
                let mut room = room_arc.write().await;

                if room.host_id.is_empty() {
                    room.host_id = user_id.clone();
                    room.host_name = name.clone();
                }
                let is_host = room.host_id == user_id || room.peers.is_empty();

                if !is_host {
                    if room.is_locked {
                        let _ = tx.send(WsMessage::JoinRejected {
                            reason: "Phòng họp hiện đang khóa bởi chủ phòng.".to_string(),
                        });
                        continue;
                    }
                    if let Some(expected_pw) = &room.passcode {
                        if passcode.as_deref().unwrap_or("") != expected_pw {
                            let _ = tx.send(WsMessage::JoinRejected {
                                reason: "Mật khẩu phòng họp không chính xác.".to_string(),
                            });
                            continue;
                        }
                    }
                }

                if room.require_approval && !is_host {
                    let pending = PendingPeer {
                        peer_id: peer_id.clone(),
                        user_id: user_id.clone(),
                        name: name.clone(),
                        mic_on,
                        cam_on,
                        tx: tx.clone(),
                    };
                    room.pending.insert(peer_id.clone(), pending);
                    let _ = tx.send(WsMessage::WaitingApproval {
                        room_code: room_code.clone(),
                        title: room.title.clone(),
                    });

                    for p in room.peers.values() {
                        if p.info.is_host {
                            let _ = p.tx.send(WsMessage::JoinRequest {
                                peer_id: peer_id.clone(),
                                user_id: user_id.clone(),
                                name: name.clone(),
                            });
                        }
                    }
                } else {
                    admit_peer(
                        &mut room,
                        peer_id.clone(),
                        user_id,
                        name,
                        is_host,
                        mic_on,
                        cam_on,
                        tx.clone(),
                    );
                }
            }

            WsMessage::ApprovePeer {
                peer_id: target_id,
                approved,
            } => {
                let mut room = room_arc.write().await;
                if !is_caller_host(&room, &peer_id) {
                    continue;
                }
                if let Some(pending) = room.pending.remove(&target_id) {
                    if approved {
                        admit_peer(
                            &mut room,
                            pending.peer_id,
                            pending.user_id,
                            pending.name,
                            false,
                            pending.mic_on,
                            pending.cam_on,
                            pending.tx,
                        );
                    } else {
                        let _ = pending.tx.send(WsMessage::JoinRejected {
                            reason: "Chủ phòng đã từ chối yêu cầu tham gia.".to_string(),
                        });
                    }
                }
            }

            WsMessage::ApproveAll => {
                let mut room = room_arc.write().await;
                if !is_caller_host(&room, &peer_id) {
                    continue;
                }
                let all_pending: Vec<PendingPeer> =
                    room.pending.drain().map(|(_, v)| v).collect();
                for pending in all_pending {
                    admit_peer(
                        &mut room,
                        pending.peer_id,
                        pending.user_id,
                        pending.name,
                        false,
                        pending.mic_on,
                        pending.cam_on,
                        pending.tx,
                    );
                }
            }

            WsMessage::Signal {
                target_peer_id,
                data,
                ..
            } => {
                let room = room_arc.read().await;
                if let Some(target) = room.peers.get(&target_peer_id) {
                    let _ = target.tx.send(WsMessage::Signal {
                        target_peer_id,
                        from_peer_id: peer_id.clone(),
                        data,
                    });
                }
            }

            WsMessage::Chat { content, .. } => {
                let trimmed = content.trim().to_string();
                if trimmed.is_empty() {
                    continue;
                }
                let mut room = room_arc.write().await;
                let sender_name = room
                    .peers
                    .get(&peer_id)
                    .map(|p| p.info.name.clone())
                    .unwrap_or_else(|| "Thành viên".to_string());
                let id = format!("m-{}", &Uuid::new_v4().to_string()[..8]);
                let timestamp = Utc::now().format("%H:%M").to_string();

                room.chat_history.push(StoredChatMessage {
                    id: id.clone(),
                    sender_id: peer_id.clone(),
                    sender_name: sender_name.clone(),
                    content: trimmed.clone(),
                    timestamp: timestamp.clone(),
                });

                let chat_msg = WsMessage::Chat {
                    id,
                    sender_id: peer_id.clone(),
                    sender_name,
                    content: trimmed,
                    timestamp,
                };
                for p in room.peers.values() {
                    let _ = p.tx.send(chat_msg.clone());
                }
            }

            WsMessage::MediaState {
                mic_on,
                cam_on,
                screen_sharing,
                hand_raised,
                ..
            } => {
                let mut room = room_arc.write().await;
                if let Some(p) = room.peers.get_mut(&peer_id) {
                    p.info.mic_on = mic_on;
                    p.info.cam_on = cam_on;
                    p.info.screen_sharing = screen_sharing;
                    p.info.hand_raised = hand_raised;
                }
                let broadcast = WsMessage::MediaState {
                    peer_id: peer_id.clone(),
                    mic_on,
                    cam_on,
                    screen_sharing,
                    hand_raised,
                };
                for (id, p) in room.peers.iter() {
                    if id != &peer_id {
                        let _ = p.tx.send(broadcast.clone());
                    }
                }
            }

            WsMessage::Reaction { emoji, .. } => {
                let room = room_arc.read().await;
                let sender_name = room
                    .peers
                    .get(&peer_id)
                    .map(|p| p.info.name.clone())
                    .unwrap_or_default();
                let react = WsMessage::Reaction {
                    peer_id: peer_id.clone(),
                    sender_name,
                    emoji,
                };
                for p in room.peers.values() {
                    let _ = p.tx.send(react.clone());
                }
            }

            WsMessage::WhiteboardDraw { stroke } => {
                let mut room = room_arc.write().await;
                if room.whiteboard.len() < 3000 {
                    room.whiteboard.push(stroke.clone());
                }
                let msg = WsMessage::WhiteboardDraw { stroke };
                for (id, p) in room.peers.iter() {
                    if id != &peer_id {
                        let _ = p.tx.send(msg.clone());
                    }
                }
            }

            WsMessage::WhiteboardClear => {
                let mut room = room_arc.write().await;
                room.whiteboard.clear();
                for p in room.peers.values() {
                    let _ = p.tx.send(WsMessage::WhiteboardClear);
                }
            }

            WsMessage::HostAction {
                action,
                target_peer_id,
            } => {
                let mut room = room_arc.write().await;
                if !is_caller_host(&room, &peer_id) {
                    continue;
                }

                match action.as_str() {
                    "lock" | "unlock" => {
                        room.is_locked = action == "lock";
                        let msg = WsMessage::RoomSettingsChanged {
                            is_locked: room.is_locked,
                            require_approval: room.require_approval,
                        };
                        for p in room.peers.values() {
                            let _ = p.tx.send(msg.clone());
                        }
                    }
                    "toggle_approval" => {
                        room.require_approval = !room.require_approval;
                        let msg = WsMessage::RoomSettingsChanged {
                            is_locked: room.is_locked,
                            require_approval: room.require_approval,
                        };
                        for p in room.peers.values() {
                            let _ = p.tx.send(msg.clone());
                        }
                    }
                    "mute" => {
                        if let Some(tid) = target_peer_id {
                            if let Some(target) = room.peers.get_mut(&tid) {
                                target.info.mic_on = false;
                                let b = WsMessage::MediaState {
                                    peer_id: tid.clone(),
                                    mic_on: false,
                                    cam_on: target.info.cam_on,
                                    screen_sharing: target.info.screen_sharing,
                                    hand_raised: target.info.hand_raised,
                                };
                                let _ = target.tx.send(WsMessage::ForceMuted);
                                for p in room.peers.values() {
                                    let _ = p.tx.send(b.clone());
                                }
                            }
                        }
                    }
                    "mute_all" => {
                        let mut updates = Vec::new();
                        for (id, p) in room.peers.iter_mut() {
                            if id != &peer_id {
                                p.info.mic_on = false;
                                let _ = p.tx.send(WsMessage::ForceMuted);
                                updates.push(WsMessage::MediaState {
                                    peer_id: id.clone(),
                                    mic_on: false,
                                    cam_on: p.info.cam_on,
                                    screen_sharing: p.info.screen_sharing,
                                    hand_raised: p.info.hand_raised,
                                });
                            }
                        }
                        for u in updates {
                            for p in room.peers.values() {
                                let _ = p.tx.send(u.clone());
                            }
                        }
                    }
                    "lower_hand" => {
                        if let Some(tid) = target_peer_id {
                            if let Some(target) = room.peers.get_mut(&tid) {
                                target.info.hand_raised = false;
                                let b = WsMessage::MediaState {
                                    peer_id: tid,
                                    mic_on: target.info.mic_on,
                                    cam_on: target.info.cam_on,
                                    screen_sharing: target.info.screen_sharing,
                                    hand_raised: false,
                                };
                                let _ = target.tx.send(WsMessage::HandLowered);
                                for p in room.peers.values() {
                                    let _ = p.tx.send(b.clone());
                                }
                            }
                        }
                    }
                    "promote_host" => {
                        if let Some(tid) = target_peer_id {
                            if room.peers.contains_key(&tid) {
                                for (id, p) in room.peers.iter_mut() {
                                    p.info.is_host = id == &tid;
                                    if p.info.is_host {
                                        room.host_id = p.info.user_id.clone();
                                        room.host_name = p.info.name.clone();
                                    }
                                }
                                let msg = WsMessage::HostChanged {
                                    new_host_peer_id: tid,
                                };
                                for p in room.peers.values() {
                                    let _ = p.tx.send(msg.clone());
                                }
                            }
                        }
                    }
                    "kick" => {
                        if let Some(tid) = target_peer_id {
                            if let Some(removed) = room.peers.remove(&tid) {
                                let _ = removed.tx.send(WsMessage::Kicked {
                                    reason: "Bạn đã bị chủ phòng mời ra khỏi cuộc họp.".to_string(),
                                });
                            }
                            for p in room.peers.values() {
                                let _ = p.tx.send(WsMessage::PeerLeft {
                                    peer_id: tid.clone(),
                                    new_host_peer_id: None,
                                });
                            }
                        }
                    }
                    "end_meeting" => {
                        let host_name = room
                            .peers
                            .get(&peer_id)
                            .map(|p| p.info.name.clone())
                            .unwrap_or_else(|| "Chủ phòng".to_string());
                        let ended_msg = WsMessage::MeetingEnded {
                            ended_by: host_name,
                        };
                        for p in room.peers.values() {
                            let _ = p.tx.send(ended_msg.clone());
                        }
                        room.peers.clear();
                        room.pending.clear();
                    }
                    _ => {}
                }
            }

            _ => {}
        }
    }

    // Cleanup on disconnect
    {
        let mut room = room_arc.write().await;
        room.pending.remove(&peer_id);
        let was_host = room
            .peers
            .remove(&peer_id)
            .map(|p| p.info.is_host)
            .unwrap_or(false);

        let mut new_host_peer_id: Option<String> = None;
        if was_host && !room.peers.is_empty() {
            if let Some((first_id, first_peer)) = room.peers.iter_mut().next() {
                first_peer.info.is_host = true;
                room.host_id = first_peer.info.user_id.clone();
                room.host_name = first_peer.info.name.clone();
                new_host_peer_id = Some(first_id.clone());
            }
        }

        for p in room.peers.values() {
            let _ = p.tx.send(WsMessage::PeerLeft {
                peer_id: peer_id.clone(),
                new_host_peer_id: new_host_peer_id.clone(),
            });
        }

        let is_empty = room.peers.is_empty();
        let duration_mins = ((Utc::now().timestamp() - room.started_at_ts).max(60) / 60) as u64;
        let max_p = room.max_participants;
        let names = room.participant_names.clone();
        let msg_count = room.chat_history.len();
        let code = room.room_code.clone();
        drop(room);

        {
            let mut history = state.history.write().await;
            if let Some(item) = history.iter_mut().find(|h| h.room_code == code) {
                item.duration_minutes = duration_mins;
                item.max_participants = max_p;
                item.participant_names = names;
                item.message_count = msg_count;
                if is_empty {
                    item.ended_at = Some(Utc::now().to_rfc3339());
                    item.status = "ended".to_string();
                }
            }
        }
        state.persist().await;
    }

    send_task.abort();
}

fn is_caller_host(room: &RoomState, peer_id: &str) -> bool {
    room.peers
        .get(peer_id)
        .map(|p| p.info.is_host)
        .unwrap_or(false)
}

#[allow(clippy::too_many_arguments)]
fn admit_peer(
    room: &mut RoomState,
    peer_id: String,
    user_id: String,
    name: String,
    is_host: bool,
    mic_on: bool,
    cam_on: bool,
    tx: mpsc::UnboundedSender<WsMessage>,
) {
    if !room.participant_names.contains(&name) {
        room.participant_names.push(name.clone());
    }

    let existing_peers: Vec<ParticipantInfo> =
        room.peers.values().map(|p| p.info.clone()).collect();

    let new_info = ParticipantInfo {
        peer_id: peer_id.clone(),
        user_id,
        name,
        is_host,
        mic_on,
        cam_on,
        screen_sharing: false,
        hand_raised: false,
    };

    let _ = tx.send(WsMessage::Joined {
        peer_id: peer_id.clone(),
        room_title: room.title.clone(),
        is_host,
        is_locked: room.is_locked,
        require_approval: room.require_approval,
        started_at_ts: room.started_at_ts,
        peers: existing_peers,
        chat_history: room.chat_history.clone(),
        whiteboard_strokes: room.whiteboard.clone(),
    });

    for p in room.peers.values() {
        let _ = p.tx.send(WsMessage::PeerJoined {
            peer: new_info.clone(),
        });
    }

    room.peers.insert(
        peer_id,
        PeerConnection {
            info: new_info,
            tx,
        },
    );

    if room.peers.len() > room.max_participants {
        room.max_participants = room.peers.len();
    }
}
