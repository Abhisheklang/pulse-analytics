import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from pulse_analytics import Pulse, hash_ratio  # noqa: E402


class FakeTransport:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def __call__(self, method, url, headers, body, timeout):
        self.calls.append((method, url, headers, body))
        status, payload = self.responses.pop(0) if self.responses else (200, {})
        return status, json.dumps(payload).encode()


class PulseTest(unittest.TestCase):
    def make(self, transport, **kwargs):
        kwargs.setdefault("flush_interval", 0)
        kwargs.setdefault("retry_base", 0.001)
        return Pulse("site-1", base_url="https://pulse.example.com/",
                     transport=transport, **kwargs)

    def test_batch_of_every_capture_kind(self):
        transport = FakeTransport([(200, [{"cache": "tok"}])])
        pulse = self.make(transport, api_key="key-1")
        pulse.pageview(url="https://shop.example.com/pricing", title="Pricing")
        pulse.identify("user-9", {"plan": "pro"})
        pulse.group("company", "acme", {"seats": 12})
        pulse.track("signup", {"source": "docs"})
        pulse.revenue(49, currency="EUR")
        pulse.ai_generation(model="m1", prompt_tokens=10, completion_tokens=5)
        self.assertEqual(pulse.flush(), {"sent": 6, "dropped": 0})
        method, url, headers, body = transport.calls[0]
        self.assertEqual(url, "https://pulse.example.com/api/batch")
        self.assertEqual(headers["x-pulse-api-key"], "key-1")
        items = json.loads(body)
        self.assertEqual(items[0]["payload"]["hostname"], "shop.example.com")
        self.assertEqual(items[1]["type"], "identify")
        self.assertEqual(items[3]["payload"]["data"]["groupId"], "acme")
        self.assertEqual(items[4]["payload"]["data"]["revenue"], 49)
        self.assertEqual(items[5]["payload"]["data"]["totalTokens"], 15)
        pulse.shutdown()

    def test_opt_out_sends_nothing(self):
        transport = FakeTransport([])
        pulse = self.make(transport)
        pulse.track("a")
        pulse.opt_out()
        pulse.track("b")
        self.assertEqual(pulse.flush(), {"sent": 0, "dropped": 0})
        self.assertEqual(transport.calls, [])
        self.assertIsNone(pulse.evaluate_flag("x"))
        pulse.shutdown()

    def test_retry_then_cache_reuse(self):
        transport = FakeTransport([(500, {}), (200, {"cache": "tok-2"}),
                                   (200, {})])
        pulse = self.make(transport)
        pulse.track("a")
        self.assertEqual(pulse.flush(), {"sent": 1, "dropped": 0})
        pulse.track("b")
        pulse.flush()
        body = json.loads(transport.calls[2][3])
        self.assertEqual(body["payload"]["cache"], "tok-2")
        pulse.shutdown()

    def test_flag_evaluation_deterministic_one_exposure(self):
        config = {"experiments": [{"key": "checkout", "variants": [
            {"name": "control", "weight": 50},
            {"name": "treatment", "weight": 50}]}]}
        transport = FakeTransport([(200, config), (200, {})])
        pulse = self.make(transport)
        first = pulse.evaluate_flag("checkout", distinct_id="u1")
        second = pulse.evaluate_flag("checkout", distinct_id="u1")
        self.assertEqual(first, second)
        self.assertIn(first, ("control", "treatment"))
        self.assertIsNone(pulse.evaluate_flag("missing"))
        pulse.flush()
        sends = [c for c in transport.calls if c[1].endswith("/api/send")]
        self.assertEqual(len(sends), 1)
        self.assertEqual(json.loads(sends[0][3])["payload"]["name"],
                         "experiment-exposure")
        self.assertTrue(0 <= hash_ratio("x") < 1)
        pulse.shutdown()


if __name__ == "__main__":
    unittest.main()
