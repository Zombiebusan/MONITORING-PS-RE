export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'HEAD') return res.status(200).end()
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).end()
  }
  return res.status(200).json({ service: 'Bot Monitoring PS/RE', status: 'online' })
}
