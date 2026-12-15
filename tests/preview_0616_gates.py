"""Offline approval and publication-gate regression for the frozen 0.6.16 candidate."""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"distribution"))
import publish_github_preview as p
R=json.loads((Path(__file__).resolve().parents[1]/"distribution/preview-0616-review.json").read_bytes())
class Gates(unittest.TestCase):
    def test_review_is_never_publication_approval(self):
        self.assertEqual(p.valid_receipt(R,review_only=True),R)
        with self.assertRaises(ValueError):p.valid_receipt(R)
        with patch.object(p,"gh") as gh:
            with self.assertRaises(ValueError):p.publish(R,[])
            gh.assert_not_called()
    def test_exact_candidate_only(self):
        # A hypothetical approval is constructed only in memory for this negative/positive gate test.
        approved=dict(R,approved_app_only=True)
        with patch.object(p,"verify_run_identity") as verify:
            p.verify_run(p.valid_receipt(approved))
            verify.assert_called_once_with(approved,"ops/preview-release-v0.6.16")
            for key,value in (("source","0"*40),("tree","0"*40),("artifact",1),("zip_sha256","0"*64),("zip_size",1)):
                with self.assertRaises(ValueError):p.verify_run(dict(approved,**{key:value}))
            self.assertEqual(verify.call_count,1)
    def test_release_branch_gate(self):
        approved=dict(R,approved_app_only=True)
        with patch.dict(os.environ,{"GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":p.REPO,"GITHUB_EVENT_NAME":"push","GITHUB_REF":"refs/heads/ops/stage-preview-v0.6.16"},clear=True),patch.object(p,"gh") as gh:
            with self.assertRaises(ValueError):p.publish(approved,[])
            gh.assert_not_called()
if __name__=="__main__":unittest.main()
