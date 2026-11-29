package product

import (
	"encoding/json"
	"testing"
)

func TestDiagramPayloadCompatibility(t *testing.T) {
	legacy := `{"figure":{"title":"Legacy","canvas":{"width":1000,"height":620},"containers":[{"id":"stage","parentId":null}],"nodes":[{"id":"a","parentId":"stage"},{"id":"b","parentId":"stage"}],"edges":[{"id":"e","source":"a","target":"b"}]}}`
	if !validFigurePayload(json.RawMessage(legacy)) {
		t.Fatal("legacy payload rejected")
	}
	for _, kind := range []string{"cylinder", "hexagon", "parallelogram", "triangle", "callout", "document"} {
		for _, routing := range []string{"orthogonal", "straight", "curved", "manual"} {
			var data map[string]any
			if err := json.Unmarshal([]byte(legacy), &data); err != nil {
				t.Fatal(err)
			}
			figure := data["figure"].(map[string]any)
			node := figure["nodes"].([]any)[0].(map[string]any)
			node["kind"] = kind
			node["rotation"] = -45
			node["locked"] = true
			node["visible"] = false
			node["visual"] = map[string]any{"shadow": true}
			group := figure["containers"].([]any)[0].(map[string]any)
			group["rotation"] = 15
			group["locked"] = false
			group["visible"] = true
			edge := figure["edges"].([]any)[0].(map[string]any)
			edge["routing"] = routing
			edge["label"] = "成功 Success"
			edge["labelPosition"] = .7
			raw, _ := json.Marshal(data)
			if !validFigurePayload(raw) {
				t.Fatalf("rejected %s/%s", kind, routing)
			}
			for key, value := range map[string]any{"rotation": 361, "visible": "no", "locked": 1, "visual": map[string]any{"shadow": "yes"}} {
				old := node[key]
				node[key] = value
				raw, _ = json.Marshal(data)
				if validFigurePayload(raw) {
					t.Fatalf("accepted invalid %s", key)
				}
				node[key] = old
			}
			for key, value := range map[string]any{"routing": "unknown", "labelPosition": .95, "label": 123} {
				old := edge[key]
				edge[key] = value
				raw, _ = json.Marshal(data)
				if validFigurePayload(raw) {
					t.Fatalf("accepted invalid %s", key)
				}
				edge[key] = old
			}
		}
	}
}
