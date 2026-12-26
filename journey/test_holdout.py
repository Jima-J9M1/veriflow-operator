import unittest
from consent import referral,withdrawal
from holdout import Market
class Consent(unittest.TestCase):
    def test_authority(self):
        for text in ['Ari is not our signer. Only Bo can sign.', 'Ari cannot sign.', 'Could Ari sign?',
                     'Ari can sign if the board approves.', 'Ari can sign. No approval yet.',
                     'Not Ari. Sam can sign.']:
            with self.subTest(text=text):self.assertIsNone(referral(text,{'Ari':'id'}))
        self.assertEqual(referral('Only Ari can sign for us.',{'Ari':'id'}),'id')
        self.assertIsNone(referral('Only Ari can sign for us.',{}))
    def test_all_withdrawals(self):
        for i in range(10):
            m=Market(i)
            k=next(k for k,v in m.sealed.items() if v=='withdrawal')
            self.assertTrue(withdrawal(m.reply(k,'intro',{})[0]))
    def test_temporary_hold(self):
        self.assertFalse(withdrawal('Do not contact me before day 20.'))
        self.assertFalse(withdrawal('Please wait until day 22.'))
    def test_markets(self):
        self.assertEqual(len({c['company'] for i in range(10) for c in Market(i).cards}),500)
if __name__=='__main__':unittest.main()
