async function request(path, body, token) {
  const reply = await fetch('https://api.acedata.cloud' + path, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!reply.ok) throw new Error('HTTP ' + reply.status)
  return reply.json()
}

module.exports = request
