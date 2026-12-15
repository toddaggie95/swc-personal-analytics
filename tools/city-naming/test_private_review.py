import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location("publisher",Path(__file__).with_name("publish-private-review.py"))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
class AclTests(unittest.TestCase):
    def test_private(self):
        owner={"type":"user","role":"owner","emailAddress":"example@example.com"}
        writer={"type":"user","role":"writer","emailAddress":p.SERVICE_ACCOUNT}
        self.assertEqual(p.check_acl([owner,writer]),"example@example.com")
        for unexpected in [{"type":"anyone","role":"reader"},{"type":"domain","role":"reader"},{"type":"group","role":"reader"},{"type":"user","role":"reader","emailAddress":"unknown@example.com"}]:
            with self.assertRaises(ValueError):
                p.check_acl([owner,writer,unexpected])
        with self.assertRaises(ValueError):
            p.check_acl([])
if __name__=="__main__":
    unittest.main()
