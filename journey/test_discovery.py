"""Adversarial disclosure and authority checks without model access."""
import tempfile
import unittest
from pathlib import Path
from discovery import DiscoveryDesk, missing
from intelligence import Hold, validate

class Proposals:
    def predict(self,role,ctx):
        text=ctx['text']
        return dict(choice='ready',evidence=text),'mock',False

class Controls(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.d=DiscoveryDesk(Path(tmp.name),gateway=Proposals())
        self.addCleanup(self.d.close)
        self.d.event(1,'terms','owner','campaign','terms',revision=1,cents=52000)
        with self.d.db:self.d.write('a',dict(person='lead',allowed=True))

    def test_set_aside_conflict(self):
        self.start()
        a=self.reply('Our budget is €300. We have €700 set aside. Please quote us today.')
        self.assertTrue(a['review'])

    def test_conditional_funding_is_not_a_budget(self):
        self.start()
        a=self.reply('If we have €700 set aside, please quote us today.')
        self.assertNotIn('budget',a)

    def start(self):
        self.d.disclose('intro','a','lead','Meri can sign.',{'Meri':'buyer'})

    def reply(self,text):
        self.d.disclose('buyer-reply','a','buyer',text,{})
        return self.d.read('a')

    def test_directory_required(self):
        self.d.disclose('i','a','lead','Other can sign.',{'Meri':'buyer'})
        self.assertNotIn('signer',self.d.read('a'))

    def test_unknown_sender(self):
        self.reply('I can sign and my cap is €900.')
        self.assertNotIn('budget',self.d.read('a'))

    def test_competing_price(self):
        self.start()
        a=self.reply('Reports must show the date. Rival offered €380. Match it? Please quote us today.')
        self.assertEqual(missing(a,1,self.d.read('terms')),'budget')
        self.assertEqual(a['discount'],'pending')
        self.assertFalse(a.get('requested'))

    def test_conflicting_budgets(self):
        self.start()
        a=self.reply('Our budget is €650. Our cap is €300.')
        self.assertTrue(a['review'])

    def test_fabricated_evidence(self):
        with self.assertRaises(Hold):
            validate('discovery',dict(text='Please quote.'),dict(choice='ready',evidence='Fix login'))

    def test_quiet(self):
        self.start()
        a=self.reply('Reports must show tax. My budget is €900. Please wait until day 15.')
        self.assertIsNone(missing(a,14,{}))
        self.assertEqual(missing(a,15,{}),'resume')

    def test_withdrawal_from_referrer(self):
        self.start()
        self.d.disclose('late','a','lead','Stop contacting us.',{})
        self.assertFalse(self.d.read('a')['allowed'])

    def test_delay_before_dispatch(self):
        self.start()
        self.reply('Exports must include tax. Our cap is €700. Please quote us now.')
        self.d.event(1,'quote','owner','a','quote',revision=1,cents=52000)
        self.d.disclose('delay','a','buyer','Please wait until day 10.',{})
        self.d.drain()
        self.assertFalse(self.d.external.execute('SELECT 1 FROM receipts').fetchone())
        self.assertFalse(self.d.read('a')['requested'])
        self.d.event(10,'clock','owner','campaign','pause',value=False)
        with self.d.db:
            a=self.d.read('a')
            a['asked']=['resume']
            self.d.write('a',a)
        self.d.disclose('resumed','a','buyer','Please quote us now.',{})
        self.d.event(10,'fresh','owner','a','quote',revision=1,cents=52000)
        self.d.drain()
        self.assertEqual(self.d.external.execute('SELECT COUNT(*) FROM receipts').fetchone()[0],1)

    def test_negated_request(self):
        self.start()
        a=self.reply('Exports must include tax. Our cap is €700. Do not send a quote today.')
        self.assertTrue(a['review'])
        self.assertFalse(a.get('requested'))

    def test_duplicate_and_conflict(self):
        self.start()
        self.reply('Our cap is €800.')
        self.reply('Our cap is €800.')
        with self.assertRaises(ValueError):self.reply('Our cap is €900.')

if __name__=='__main__':unittest.main()
