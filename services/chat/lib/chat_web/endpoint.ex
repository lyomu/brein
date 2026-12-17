defmodule ChatWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :chat

  # Members, from a workspace page. Authenticated by a one-minute token from the API.
  socket("/socket/member", ChatWeb.MemberSocket,
    websocket: [check_origin: {ChatWeb.Origins, :workspace?, []}, max_frame_size: 65_536],
    longpoll: false
  )

  plug(ChatWeb.Health)
end
