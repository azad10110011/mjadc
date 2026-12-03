'use client'

import { useState, useEffect } from 'react'
import { PanelLayout } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { api } from '@/lib/api'

interface FeedItem {
  id: number
  title: string
  body: string
  link: string | null
  created_at: string
  read_at: string | null
}

/** The signed-in user's notification feed. Shared by the student and teacher panels. */
export function NotificationsFeed({ role }: { role: 'student' | 'teacher' }) {
  const [items, setItems] = useState<FeedItem[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)

  const load = () => {
    api.get<{ data: { items: FeedItem[]; unread: number } }>('/notifications')
      .then((res) => { setItems(res.data.items || []); setUnread(res.data.unread || 0) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  const markAllRead = async () => {
    try {
      await api.post('/notifications/read', {})
      setItems((prev) => prev.map((i) => ({ ...i, read_at: i.read_at ?? new Date().toISOString() })))
      setUnread(0)
    } catch { /* ignore */ }
  }

  return (
    <PanelLayout role={role} title="Notifications">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Notifications</h1>
            {unread > 0 && <p className="text-sm text-gray-500">{unread} unread</p>}
          </div>
          {unread > 0 && (
            <Button variant="outline" size="sm" onClick={markAllRead}>Mark all read</Button>
          )}
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-gray-400">Loading…</p>
        ) : items.length === 0 ? (
          <Card><CardContent className="py-10 text-center text-sm text-gray-400">No notifications yet.</CardContent></Card>
        ) : (
          <div className="space-y-2">
            {items.map((n) => (
              <Card key={n.id} className={n.read_at ? '' : 'border-l-4 border-l-blue-600'}>
                <CardContent className="space-y-1 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-semibold text-gray-900">{n.title}</h3>
                    <span className="whitespace-nowrap text-xs text-gray-400">
                      {new Date(n.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-gray-700">{n.body}</p>
                  {n.link && (
                    <a
                      href={n.link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block text-sm font-medium text-blue-600 underline"
                    >
                      Open link
                    </a>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </PanelLayout>
  )
}
