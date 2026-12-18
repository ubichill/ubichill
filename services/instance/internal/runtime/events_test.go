package runtime

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func fullTransform() Object {
	return Object{"x": float64(0), "y": float64(0), "z": float64(0), "w": float64(10), "h": float64(10), "scale": float64(1), "rotation": float64(0)}
}
func request(t *testing.T, c *websocket.Conn, event, id string, data any) Object {
	t.Helper()
	if err := c.WriteJSON(Frame{Event: event, ID: id, Data: encoded(data)}); err != nil {
		t.Fatal(err)
	}
	out, _ := object(receive(t, c, id).Data)
	return out
}
func createEntity(t *testing.T, c *websocket.Conn, data Object) string {
	t.Helper()
	out := request(t, c, "entity:create", "create-"+newID(), Object{"type": "pen:stroke", "transform": fullTransform(), "data": data})
	if out["success"] != true {
		t.Fatalf("create: %v", out)
	}
	return str(out["entity"].(map[string]any)["id"])
}
func entityIn(s *Server, room, id string) Object {
	r := s.room(room)
	r.mu.Lock()
	defer r.mu.Unlock()
	return clone(r.entities[id])
}
func putEntity(s *Server, room string, e Object) {
	r := s.room(room)
	r.mu.Lock()
	defer r.mu.Unlock()
	r.put(str(e["id"]), e)
}

// expectNone proves event was not delivered before a request issued afterwards was answered.
func expectNone(t *testing.T, c *websocket.Conn, event string) {
	t.Helper()
	id := "barrier-" + newID()
	if err := c.WriteJSON(Frame{Event: "state:get", ID: id, Data: encoded(Object{"key": "barrier"})}); err != nil {
		t.Fatal(err)
	}
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		var f Frame
		if err := c.ReadJSON(&f); err != nil {
			t.Fatal(err)
		}
		if f.Event == event {
			t.Fatalf("unexpected %s: %s", event, f.Data)
		}
		if f.ReplyTo == id {
			return
		}
	}
}

func TestEntityCreateRejectsInvalidInput(t *testing.T) {
	s, h := start(t, false)
	alice := connect(t, s, h, "a", "alice")
	valid := func(overrides Object) Object {
		e := Object{"type": "pen:stroke", "transform": fullTransform(), "data": Object{}}
		for k, v := range overrides {
			e[k] = v
		}
		return e
	}
	scaled := fullTransform()
	scaled["scale"] = float64(0)
	far := fullTransform()
	far["x"] = 1e8
	partial := fullTransform()
	delete(partial, "rotation")
	extra := fullTransform()
	extra["skew"] = float64(1)
	cases := map[string]Object{
		"core type":            valid(Object{"type": "core:Collider"}),
		"reserved entity type": valid(Object{"type": "__entity__"}),
		"type without scope":   valid(Object{"type": "stroke"}),
		"type with spaces":     valid(Object{"type": "pen:bad type"}),
		"data array":           valid(Object{"data": []any{}}),
		"data missing":         {"type": "pen:stroke", "transform": fullTransform()},
		"transform missing":    {"type": "pen:stroke", "data": Object{}},
		"transform partial":    valid(Object{"transform": partial}),
		"transform extra key":  valid(Object{"transform": extra}),
		"scale zero":           valid(Object{"transform": scaled}),
		"position too far":     valid(Object{"transform": far}),
		"empty entityId":       valid(Object{"entityId": ""}),
		"long parentEntityId":  valid(Object{"parentEntityId": strings.Repeat("p", 201)}),
		"numeric entityId":     valid(Object{"entityId": float64(1)}),
		"oversized data":       valid(Object{"data": Object{"blob": strings.Repeat("x", 65536)}}),
	}
	for name, payload := range cases {
		out := request(t, alice, "entity:create", "c-"+strings.ReplaceAll(name, " ", "-"), payload)
		if out["success"] != false {
			t.Errorf("%s: accepted %v", name, out)
		}
	}
	r := s.room("a")
	r.mu.Lock()
	count := len(r.entities)
	r.mu.Unlock()
	if count != 0 {
		t.Fatalf("rejected creates changed state: %d entities", count)
	}
	// Without a request ID the server cannot return the generated entity.
	_ = alice.WriteJSON(Frame{Event: "entity:create", Data: encoded(valid(nil))})
	var message string
	_ = json.Unmarshal(receive(t, alice, "error").Data, &message)
	if message == "" {
		t.Fatal("missing request ID was not reported")
	}
}

func TestEntityCreateKeepsHierarchy(t *testing.T) {
	s, h := start(t, false)
	alice := connect(t, s, h, "a", "alice")
	bob := connect(t, s, h, "a", "bob")
	putEntity(s, "a", Object{"id": "pen::0", "entityId": "pen", "type": "pen:canvas", "transform": fullTransform(), "data": Object{}})

	payload := Object{
		"type": "pen:stroke", "entityId": "stroke", "parentEntityId": "pen",
		"transform": fullTransform(), "data": Object{},
	}
	reply := request(t, alice, "entity:create", "spawn-stroke", payload)
	created, ok := object(encoded(reply["entity"]))
	if reply["success"] != true || !ok || str(created["id"]) == "" {
		t.Fatalf("spawn に失敗: %v", reply)
	}
	broadcast, ok := object(receive(t, bob, "entity:created").Data)
	if !ok || broadcast["id"] != created["id"] {
		t.Fatalf("同じ Component の通知が届かない: %v", broadcast)
	}
	for _, received := range []Object{created, broadcast} {
		if received["entityId"] != "stroke" || received["parentEntityId"] != "pen" {
			t.Fatalf("spawn の親子関係が失われた: %v", received)
		}
	}
}

func TestEntityPatchRules(t *testing.T) {
	s, h := start(t, false)
	alice := connect(t, s, h, "a", "alice")
	bob := connect(t, s, h, "a", "bob")
	id := createEntity(t, alice, Object{"a": float64(1), "nested": Object{"x": float64(1)}})
	receive(t, bob, "entity:created")

	for _, key := range []string{"id", "type", "entityId", "parentEntityId"} {
		out := request(t, alice, "entity:patch", "immutable-"+key, Object{"entityId": id, "patch": Object{key: "changed", "data": Object{"a": float64(9)}}})
		if out["success"] != false {
			t.Fatalf("%s was mutable", key)
		}
	}
	if e := entityIn(s, "a", id); e["type"] != "pen:stroke" || e["data"].(map[string]any)["a"] != float64(1) {
		t.Fatalf("rejected patch partially applied: %v", e)
	}

	out := request(t, alice, "entity:patch", "merge", Object{"entityId": id, "patch": Object{
		"ownerId":   "bob",
		"data":      Object{"b": float64(2), "nested": Object{"y": float64(2)}},
		"transform": Object{"x": float64(5)},
	}})
	if out["success"] != true {
		t.Fatalf("merge: %v", out)
	}
	patched, _ := object(receive(t, bob, "entity:patched").Data)
	if _, leaked := patched["patch"].(map[string]any)["ownerId"]; leaked {
		t.Fatal("ownerId was relayed")
	}
	e := entityIn(s, "a", id)
	data := e["data"].(map[string]any)
	tr := e["transform"].(map[string]any)
	if e["ownerId"] != "alice" {
		t.Fatal("ownerId changed by patch")
	}
	if data["a"] != float64(1) || data["b"] != float64(2) {
		t.Fatalf("data is not shallow-merged: %v", data)
	}
	if nested := data["nested"].(map[string]any); nested["x"] != nil || nested["y"] != float64(2) {
		t.Fatalf("nested data must be replaced, not deep-merged: %v", nested)
	}
	if tr["x"] != float64(5) || tr["w"] != float64(10) {
		t.Fatalf("transform is not merged: %v", tr)
	}

	out = request(t, alice, "entity:patch", "lock", Object{"entityId": id, "patch": Object{"lockedBy": "bob"}})
	if out["success"] != true || entityIn(s, "a", id)["lockedBy"] != "alice" {
		t.Fatal("lock must be taken by the sender, not the requested user")
	}
	receive(t, bob, "entity:patched")
	if out := request(t, bob, "entity:patch", "locked", Object{"entityId": id, "patch": Object{"data": Object{"c": float64(3)}}}); out["success"] != false {
		t.Fatal("patched an entity locked by another user")
	}
	if out := request(t, bob, "entity:patch", "steal", Object{"entityId": id, "patch": Object{"lockedBy": nil}}); out["success"] != false {
		t.Fatal("released another user's lock")
	}
	if out := request(t, alice, "entity:patch", "release", Object{"entityId": id, "patch": Object{"lockedBy": nil}}); out["success"] != true {
		t.Fatal("owner could not release lock")
	}
	receive(t, bob, "entity:patched")
	if out := request(t, bob, "entity:patch", "after-release", Object{"entityId": id, "patch": Object{"data": Object{"c": float64(3)}}}); out["success"] != true {
		t.Fatal("released lock still blocks others")
	}

	for name, payload := range map[string]Object{
		"missing entity":    {"entityId": "missing", "patch": Object{"data": Object{}}},
		"invalid transform": {"entityId": id, "patch": Object{"transform": Object{"x": "1"}}},
		"unknown transform": {"entityId": id, "patch": Object{"transform": Object{"skew": float64(1)}}},
		"data not object":   {"entityId": id, "patch": Object{"data": "x"}},
		"patch not object":  {"entityId": id, "patch": "x"},
	} {
		if out := request(t, alice, "entity:patch", "bad-"+strings.ReplaceAll(name, " ", "-"), payload); out["success"] != false {
			t.Errorf("%s: accepted", name)
		}
	}
	// Each patch is small, but the merged entity must stay bounded.
	for i := range 2 {
		out = request(t, alice, "entity:patch", "grow-"+string(rune('a'+i)), Object{"entityId": id, "patch": Object{"data": Object{string(rune('a'+i)) + "blob": strings.Repeat("x", 40000)}}})
	}
	if out["success"] != false {
		t.Fatal("entity grew past the size limit")
	}
}

func TestEntityDeleteRules(t *testing.T) {
	s, h := start(t, false)
	alice := connect(t, s, h, "a", "alice")
	bob := connect(t, s, h, "a", "bob")
	putEntity(s, "a", Object{"id": "shared", "type": "pen:stroke", "ownerId": nil, "lockedBy": nil, "transform": fullTransform(), "data": Object{}})
	putEntity(s, "a", Object{"id": "held", "type": "pen:stroke", "ownerId": nil, "lockedBy": "alice", "transform": fullTransform(), "data": Object{}})
	own := createEntity(t, alice, Object{})
	receive(t, bob, "entity:created")

	if out := request(t, bob, "entity:delete", "held", "held"); out["success"] != false {
		t.Fatal("deleted an entity locked by another user")
	}
	if out := request(t, bob, "entity:delete", "missing", "missing"); out["success"] != false {
		t.Fatal("deleted a missing entity")
	}
	if out := request(t, bob, "entity:delete", "not-string", Object{"id": own}); out["success"] != false {
		t.Fatal("accepted a non-string id")
	}
	if out := request(t, bob, "entity:delete", "shared", "shared"); out["success"] != true {
		t.Fatal("unowned entity should be deletable by anyone")
	}
	receive(t, alice, "entity:deleted")
	if out := request(t, alice, "entity:delete", "own", own); out["success"] != true {
		t.Fatal("owner could not delete")
	}
	var deleted string
	_ = json.Unmarshal(receive(t, bob, "entity:deleted").Data, &deleted)
	if deleted != own || entityIn(s, "a", own) != nil {
		t.Fatal("delete was not applied")
	}
}

// entity:ephemeral の送信者はサーバーが付ける（senderId）。中身の userId や、送り手が付けた senderId では偽れない。
// 別の Pod から中継されてきた接続でも、owner がチケットで確かめた userId を付ける。
func TestEphemeralCarriesTheSenderSetByTheServer(t *testing.T) {
	c := newCluster()
	owner, edge := c.pod(t, "node-a"), c.pod(t, "node-b")
	provision(t, owner, "room")
	owner.maintain()
	edge.maintain()
	alice, out := joinWith(t, edge.http, "room", memberGrant(t, owner, "room", "alice"))
	joined(t, out)
	bob, out := joinWith(t, owner.http, "room", memberGrant(t, owner, "room", "bob"))
	joined(t, out)
	id := createEntity(t, alice, Object{})
	receive(t, bob, "entity:created")

	for name, sent := range map[string]Object{
		"spoofed userId in data": {"entityId": id, "data": Object{"type": "chat", "userId": "bob", "data": "hi"}},
		"spoofed senderId":       {"entityId": id, "data": Object{"type": "chat", "userId": "bob"}, "senderId": "bob"},
		"data without an object": {"entityId": id, "data": "raw"},
	} {
		if err := alice.WriteJSON(Frame{Event: "entity:ephemeral", Data: encoded(sent)}); err != nil {
			t.Fatal(err)
		}
		got, _ := object(receive(t, bob, "entity:ephemeral").Data)
		if got["senderId"] != "alice" || got["entityId"] != id || string(encoded(got["data"])) != string(encoded(sent["data"])) {
			t.Fatalf("%s: relayed %v", name, got)
		}
	}
}

func TestEphemeralCursorAndStatus(t *testing.T) {
	s, h := start(t, false)
	alice := connect(t, s, h, "a", "alice")
	bob := connect(t, s, h, "a", "bob")
	id := createEntity(t, alice, Object{})
	receive(t, bob, "entity:created")

	if out := request(t, alice, "entity:ephemeral", "eph-missing", Object{"entityId": "missing", "data": Object{}}); out["success"] != false {
		t.Fatal("ephemeral for missing entity accepted")
	}
	if out := request(t, alice, "entity:ephemeral", "eph-big", Object{"entityId": id, "data": strings.Repeat("x", 32768)}); out["success"] != false {
		t.Fatal("oversized ephemeral accepted")
	}
	_ = alice.WriteJSON(Frame{Event: "entity:ephemeral", Data: encoded(Object{"entityId": id, "data": Object{"t": float64(1)}})})
	ephemeral, _ := object(receive(t, bob, "entity:ephemeral").Data)
	if ephemeral["entityId"] != id {
		t.Fatalf("ephemeral not relayed: %v", ephemeral)
	}

	_ = alice.WriteJSON(Frame{Event: "cursor:move", Data: encoded(Object{"position": Object{"x": float64(3), "y": float64(4)}, "heldEntityId": id})})
	moved, _ := object(receive(t, bob, "cursor:moved").Data)
	if moved["userId"] != "alice" || moved["heldEntityId"] != id || moved["position"].(map[string]any)["x"] != float64(3) {
		t.Fatalf("cursor not relayed: %v", moved)
	}
	if out := request(t, alice, "cursor:move", "far", Object{"position": Object{"x": 1e8, "y": float64(0)}}); out["success"] != false {
		t.Fatal("out-of-range cursor accepted")
	}
	if out := request(t, alice, "status:update", "bad-status", "sleeping"); out["success"] != false {
		t.Fatal("unknown status accepted")
	}
	_ = alice.WriteJSON(Frame{Event: "status:update", Data: encoded("busy")})
	changed, _ := object(receive(t, bob, "status:changed").Data)
	if changed["userId"] != "alice" || changed["status"] != "busy" {
		t.Fatalf("status not relayed: %v", changed)
	}
	// A later joiner sees the stored cursor and status.
	_ = connect(t, s, h, "a", "carol")
	r := s.room("a")
	r.mu.Lock()
	user := clone(r.members["alice"].user)
	r.mu.Unlock()
	if user["status"] != "busy" || user["position"].(map[string]any)["y"] != float64(4) {
		t.Fatalf("user state not stored: %v", user)
	}
}

// 座標は x・y だけを保存して配る。余分なキーを付けた入室・cursor:move は、余分を落として届く（他の全員へ大きな値を配らせない）。
func TestPositionKeepsOnlyXAndY(t *testing.T) {
	s, h := start(t, false)
	bob := connect(t, s, h, "a", "bob")
	padded := func(x, y float64) Object {
		return Object{"x": x, "y": y, "z": float64(9), "blob": strings.Repeat("x", 60<<10), "nested": Object{"x": float64(0)}}
	}
	expectXY := func(label string, got any, x, y float64) {
		t.Helper()
		if want := (Object{"x": x, "y": y}); string(encoded(got)) != string(encoded(want)) {
			t.Fatalf("%s: position = %.80s, want %s", label, encoded(got), encoded(want))
		}
	}
	enterAs := func(user string, position Object) *websocket.Conn {
		t.Helper()
		c := dial(t, h)
		token := s.sign(ticket{"a", user, time.Now().Add(time.Minute).Unix(), "member", "", "", false})
		if err := c.WriteJSON(Frame{Event: "world:join", ID: "join", Data: encoded(Object{
			"instanceId": "a", "token": token, "user": Object{"name": user, "status": "online", "position": position},
		})}); err != nil {
			t.Fatal(err)
		}
		if out, _ := object(receive(t, c, "join").Data); out["success"] != true {
			t.Fatalf("join %s: %v", user, out)
		}
		return c
	}

	alice := enterAs("alice", padded(1, 2))
	joinedUser, _ := object(receive(t, bob, "user:joined").Data)
	expectXY("user:joined", joinedUser["position"], 1, 2)

	if err := alice.WriteJSON(Frame{Event: "cursor:move", Data: encoded(Object{"position": padded(3, 4)})}); err != nil {
		t.Fatal(err)
	}
	moved, _ := object(receive(t, bob, "cursor:moved").Data)
	expectXY("cursor:moved", moved["position"], 3, 4)

	carol := enterAs("carol", Object{"x": float64(0), "y": float64(0)})
	var list []Object
	if err := json.Unmarshal(receive(t, carol, "users:update").Data, &list); err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(list, func(u Object) bool { return u["id"] == "alice" }) {
		t.Fatalf("users:update = %v", list)
	}
	for _, u := range list {
		if u["id"] == "alice" {
			expectXY("users:update", u["position"], 3, 4)
		}
	}
	snapshot, ok := s.room("a").freeze()
	if !ok {
		t.Fatal("freeze")
	}
	for _, m := range snapshot.Members {
		if m.ID == "alice" {
			expectXY("handoff snapshot", m.User["position"], 3, 4)
		}
	}
}
