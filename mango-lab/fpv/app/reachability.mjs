// A successful handshake proves reachability for that peer only. No addresses
// or room codes are persisted or exposed through the status endpoint.
export function invitationStatus(host, clients) {
  if (host.startsWith("127.")) return "loopback";
  for (const client of clients)
    if (client.external && client.alive && client.readyState === 1)
      return "peer";
  return "unconfirmed";
}
