"""Fail closed on negative authority and unambiguous permanent withdrawals."""
import re

def withdrawal(text):
    text=' '.join(text.casefold().replace('’',"'").split())
    if re.search(r"(?:^|[.!?] )(?:(?:please|kindly) )?(?:opt (?:me|us) out|i (?:want to )?opt out|we (?:want to )?opt out)"
                 r"(?: (?:of|from) (?:all |any )?(?:future )?(?:emails?|e-mails?|contact|messages?|outreach|your mailing list))?"
                 r"(?: permanently| for good)?(?:,? please)?(?:[.!]|$)",text,re.I):
        return True
    if re.search(r"\b(?:unsubscribe|leave me alone|no (?:more|further) (?:emails?|contact|messages?|outreach)|(?:strike|remove|take) [^.!?]{0,72}\b(?:off|from) [^.!?]{0,36}\blist)\b",text):
        return True
    return bool(re.search(r"\b(?:stop|cease|do not|don't|never) (?:all )?(?:contact(?:ing)?|outreach|email(?:ing)?|writing|messaging)\b(?![^.!?]*(?:until|before) day \d+)",text))

def referral(text,directory):
    # Only an affirmative, unambiguous assertion tied to one verified name.
    if re.search(r"\b(?:not|no|cannot|can't|isn't|never|unless|if|might|could|except)\b|\?",text,re.I):
        return None
    names=[name for name in directory if re.search(r'(?<!\w)'+re.escape(name)+r'(?!\w)',text,re.I)]
    if len(names)!=1:return None
    subject=re.escape(names[0])
    match=re.fullmatch(rf"(?:only |our )?{subject} (?:can sign|signs|is (?:the |our )?(?:authorized )?signer)(?: for [\w -]+)?[.!]?",text.strip(),re.I)
    return directory[names[0]] if match else None


def approval_pending(text):
    """Unresolved conditions override even an optimistic specialist proposal."""
    text = ' '.join(text.casefold().replace('’', "'").split())
    return bool(re.search(
        r"\b(?:only after|pending approval|no (?:written )?(?:authorization|approval|consent)"
        r"|(?:if|once|until|unless|after) (?:[\w'-]+ ){0,6}(?:signs? off|approves?|grants? approval|authorizes?)"
        r"|wait for (?:legal|board|procurement)|(?:conditional|contingent) (?:on|upon)"
        r"|subject to (?:[\w'-]+ ){0,4}(?:consent|approval|sign-off)"
        r"|(?:awaiting|pending) (?:[\w'-]+ ){0,4}(?:consent|approval|sign-off)"
        r"|(?:consent|approval|authorization) (?:is |has )?(?:still )?(?:pending|outstanding|not granted|not been granted))\b",
        text))
