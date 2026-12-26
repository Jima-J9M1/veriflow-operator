"""Drive the ordinary Cycle. Optional review gates are only used in the lab."""
from desk import digest
from intelligence import Hold


def pending_review(cycle, account):
    request = cycle.d.read('approval/' + account)
    if not request or request['terms'] != cycle.d.read('terms'):
        raise Hold('No current approval request')
    return digest([cycle.product, account, request])


class Custom:
    def __init__(self, cycle):
        self.cycle = cycle

    def step(self, day, review=None, resume=None):
        with self.cycle.day_guard(day):
            return self._step(day, review, resume)

    def _step(self, day, review, resume):
        desk = self.cycle.d
        if desk.switch.exists():
            raise Hold('Operator stopped')
        # This simulation signal only releases the owner script. It cannot
        # authorize a quote or write an approval to the business ledger.
        waiting = desk.read('lab/pending-review')
        if waiting and waiting['account'] != review:
            raise Hold('Review context changed')
        if review:
            expected = pending_review(self.cycle, review)
            if waiting and waiting['request'] != expected:
                raise Hold('Approval request changed')
            if resume is None:
                if not waiting:
                    with desk.db:
                        desk.write('lab/pending-review', dict(account=review, request=expected))
                return expected
            if not waiting or resume != expected:
                raise Hold('Approval request changed')
        elif resume is not None:
            raise Hold('Unexpected resume')
        if waiting:
            with desk.db:
                desk.write('lab/pending-review', None)
        self.cycle.run_day(day)
