package product

import (
	"sync"
	"time"
)

type CollabEvent struct {
	Name string
	Data any
}
type Presence struct {
	ClientID    string    `json:"clientId"`
	UserID      string    `json:"userId"`
	UserName    string    `json:"userName"`
	Color       string    `json:"color"`
	TargetID    string    `json:"targetId"`
	TargetLabel string    `json:"targetLabel"`
	UpdatedAt   time.Time `json:"updatedAt"`
}
type CollabHub struct {
	mu          sync.Mutex
	subscribers map[string]map[chan CollabEvent]bool
	presence    map[string]map[string]Presence
}

func NewCollabHub() *CollabHub {
	return &CollabHub{subscribers: map[string]map[chan CollabEvent]bool{}, presence: map[string]map[string]Presence{}}
}
func (h *CollabHub) Subscribe(project string) (<-chan CollabEvent, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	ch := make(chan CollabEvent, 32)
	if h.subscribers[project] == nil {
		h.subscribers[project] = map[chan CollabEvent]bool{}
	}
	h.subscribers[project][ch] = true
	return ch, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.subscribers[project], ch)
		if len(h.subscribers[project]) == 0 {
			delete(h.subscribers, project)
		}
	}
}
func (h *CollabHub) Publish(project, name string, data any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subscribers[project] {
		select {
		case ch <- CollabEvent{name, data}:
		default: // A slow reader gets a resync signal rather than stale events.
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- CollabEvent{"connected", map[string]bool{"resync": true}}:
			default:
			}
		}
	}
}
func (h *CollabHub) Peers(project string) []Presence {
	h.mu.Lock()
	defer h.mu.Unlock()
	peers := []Presence{}
	for id, p := range h.presence[project] {
		if time.Since(p.UpdatedAt) > 35*time.Second {
			delete(h.presence[project], id)
		} else {
			peers = append(peers, p)
		}
	}
	if len(h.presence[project]) == 0 {
		delete(h.presence, project)
	}
	return peers
}
func (h *CollabHub) Touch(project string, p Presence) bool {
	h.mu.Lock()
	if h.presence[project] == nil {
		h.presence[project] = map[string]Presence{}
	}
	if old, ok := h.presence[project][p.ClientID]; ok && old.UserID != p.UserID {
		h.mu.Unlock()
		return false
	}
	p.UpdatedAt = time.Now()
	h.presence[project][p.ClientID] = p
	h.mu.Unlock()
	h.Publish(project, "presence", h.Peers(project))
	return true
}
func (h *CollabHub) Leave(project, client, user string) {
	h.mu.Lock()
	if h.presence[project][client].UserID == user {
		delete(h.presence[project], client)
	}
	h.mu.Unlock()
	h.Publish(project, "presence", h.Peers(project))
}
