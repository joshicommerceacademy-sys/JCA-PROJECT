export interface InstructionOptions {
  durationMinutes: number
  /** Minutes after the candidate's start before the Done Exam button appears (0 = from the start). */
  submitButtonAfterMinutes: number
  /** true: the full duration counts from when the candidate begins, even if they join late. */
  compensateLateLogin: boolean
}

// Built from the exam's own settings so the rules shown to the candidate are the rules that are
// actually enforced (duration, when Done Exam appears, how late joiners are timed).
export type InstructionLang = "en" | "hi" | "mr"

export function buildInstructions(o: InstructionOptions, lang: InstructionLang = "en"): string[] {
  if (lang === "hi") return buildInstructionsHi(o)
  if (lang === "mr") return buildInstructionsMr(o)
  const list: string[] = []

  list.push(`This exam is ${o.durationMinutes} minutes long. The timer starts when you begin the exam and runs continuously until it reaches zero.`)
  list.push(
    o.compensateLateLogin
      ? "If you are allowed in after the scheduled start time, you still get the full duration from the moment you begin."
      : "If you are allowed in after the scheduled start time, you only get the time left until the common end time of the exam."
  )

  if (o.submitButtonAfterMinutes > 0) {
    list.push(
      `The "Done Exam" button appears on the last question only after ${o.submitButtonAfterMinutes} minute${o.submitButtonAfterMinutes === 1 ? "" : "s"} from the start of your exam (for this ${o.durationMinutes}-minute exam). Until then you cannot submit manually. When the timer ends, your exam is submitted automatically.`
    )
  } else {
    list.push('The "Done Exam" button is available on the last question. When the timer ends, your exam is submitted automatically.')
  }

  list.push(
    "You can move between questions freely using the question palette or the Next / Previous buttons, and you may change an answer at any time before submitting.",
    "Do not switch tabs or minimize the browser — this will be flagged and may auto-submit your exam.",
    "This exam must be taken in fullscreen mode. Exiting fullscreen or switching tabs more than once will auto-submit your exam.",
    "Do not refresh or close the browser window during the exam.",
    "If your internet connection drops during the exam, keep the exam window open. Your answers are kept on this computer and are sent automatically when the connection returns; you can carry on and finish the exam.",
    "Your roll number can be used to start the exam only once. If the exam window is closed or you are disconnected, ask the invigilator to re-enable your roll number.",
    "Once submitted, answers cannot be changed under any circumstances.",
    "The exam will not open before its scheduled start time, even if you are logged in earlier.",
  )
  return list
}

// ---- Hindi and Marathi versions: the same rules, in the same order, with the same exam values ----------------------
function buildInstructionsHi(o: InstructionOptions): string[] {
  return [
    `यह परीक्षा ${o.durationMinutes} मिनट की है। टाइमर तब शुरू होता है जब आप परीक्षा शुरू करते हैं और शून्य होने तक लगातार चलता रहता है।`,
    o.compensateLateLogin
      ? "यदि आपको निर्धारित प्रारंभ समय के बाद प्रवेश दिया जाता है, तब भी आपको परीक्षा शुरू करने के क्षण से पूरा समय मिलेगा।"
      : "यदि आपको निर्धारित प्रारंभ समय के बाद प्रवेश दिया जाता है, तो आपको केवल परीक्षा के सामान्य समाप्ति समय तक का शेष समय मिलेगा।",
    o.submitButtonAfterMinutes > 0
      ? `"Done Exam" बटन आपकी परीक्षा शुरू होने के ${o.submitButtonAfterMinutes} मिनट बाद ही अंतिम प्रश्न पर दिखाई देता है (इस ${o.durationMinutes} मिनट की परीक्षा के लिए)। तब तक आप स्वयं सबमिट नहीं कर सकते। टाइमर समाप्त होने पर आपकी परीक्षा अपने-आप सबमिट हो जाती है।`
      : '"Done Exam" बटन अंतिम प्रश्न पर उपलब्ध है। टाइमर समाप्त होने पर आपकी परीक्षा अपने-आप सबमिट हो जाती है।',
    "आप प्रश्न पैलेट या Next / Previous बटनों से प्रश्नों के बीच आसानी से आ-जा सकते हैं, और सबमिट करने से पहले किसी भी समय अपना उत्तर बदल सकते हैं।",
    "टैब न बदलें और ब्राउज़र को मिनिमाइज़ न करें — इसे चिह्नित किया जाएगा और आपकी परीक्षा अपने-आप सबमिट हो सकती है।",
    "यह परीक्षा फुलस्क्रीन मोड में देनी होगी। फुलस्क्रीन से बाहर निकलने या एक से अधिक बार टैब बदलने पर आपकी परीक्षा अपने-आप सबमिट हो जाएगी।",
    "परीक्षा के दौरान ब्राउज़र विंडो को रिफ़्रेश या बंद न करें।",
    "यदि परीक्षा के दौरान आपका इंटरनेट कनेक्शन टूट जाए, तो परीक्षा विंडो खुली रखें। आपके उत्तर इस कंप्यूटर पर सुरक्षित रहते हैं और कनेक्शन लौटते ही अपने-आप भेज दिए जाते हैं; आप परीक्षा जारी रखकर पूरी कर सकते हैं।",
    "आपका रोल नंबर परीक्षा शुरू करने के लिए केवल एक बार उपयोग किया जा सकता है। यदि परीक्षा विंडो बंद हो जाए या आप डिस्कनेक्ट हो जाएँ, तो निरीक्षक से अपना रोल नंबर पुनः सक्षम करने के लिए कहें।",
    "एक बार सबमिट करने के बाद, किसी भी परिस्थिति में उत्तर बदले नहीं जा सकते।",
    "निर्धारित प्रारंभ समय से पहले परीक्षा नहीं खुलेगी, भले ही आप पहले लॉगिन कर लें।",
  ]
}

function buildInstructionsMr(o: InstructionOptions): string[] {
  return [
    `ही परीक्षा ${o.durationMinutes} मिनिटांची आहे. तुम्ही परीक्षा सुरू केल्यावर टायमर सुरू होतो आणि शून्य होईपर्यंत सतत चालू राहतो.`,
    o.compensateLateLogin
      ? "निर्धारित सुरू होण्याच्या वेळेनंतर तुम्हाला प्रवेश दिल्यास, तुम्ही परीक्षा सुरू केल्यापासून तुम्हाला पूर्ण कालावधी मिळेल."
      : "निर्धारित सुरू होण्याच्या वेळेनंतर तुम्हाला प्रवेश दिल्यास, परीक्षेच्या सामायिक समाप्तीच्या वेळेपर्यंत उरलेला वेळच तुम्हाला मिळेल.",
    o.submitButtonAfterMinutes > 0
      ? `"Done Exam" बटण तुमची परीक्षा सुरू झाल्यापासून ${o.submitButtonAfterMinutes} मिनिटांनंतरच शेवटच्या प्रश्नावर दिसते (या ${o.durationMinutes} मिनिटांच्या परीक्षेसाठी). तोपर्यंत तुम्ही स्वतः सबमिट करू शकत नाही. टायमर संपल्यावर तुमची परीक्षा आपोआप सबमिट होते.`
      : '"Done Exam" बटण शेवटच्या प्रश्नावर उपलब्ध आहे. टायमर संपल्यावर तुमची परीक्षा आपोआप सबमिट होते.',
    "प्रश्न पॅलेट किंवा Next / Previous बटणांनी तुम्ही प्रश्नांमध्ये मोकळेपणाने फिरू शकता, आणि सबमिट करण्यापूर्वी कधीही उत्तर बदलू शकता.",
    "टॅब बदलू नका किंवा ब्राउझर मिनिमाइझ करू नका — याची नोंद केली जाईल आणि तुमची परीक्षा आपोआप सबमिट होऊ शकते.",
    "ही परीक्षा फुलस्क्रीन मोडमध्येच द्यावी लागेल. फुलस्क्रीनमधून बाहेर पडल्यास किंवा एकापेक्षा जास्त वेळा टॅब बदलल्यास तुमची परीक्षा आपोआप सबमिट होईल.",
    "परीक्षेदरम्यान ब्राउझर विंडो रिफ्रेश किंवा बंद करू नका.",
    "परीक्षेदरम्यान तुमचे इंटरनेट कनेक्शन तुटल्यास, परीक्षेची विंडो उघडी ठेवा. तुमची उत्तरे या संगणकावर जतन राहतात आणि कनेक्शन परत येताच आपोआप पाठवली जातात; तुम्ही परीक्षा पुढे सुरू ठेवून पूर्ण करू शकता.",
    "तुमचा रोल नंबर परीक्षा सुरू करण्यासाठी फक्त एकदाच वापरता येतो. परीक्षेची विंडो बंद झाल्यास किंवा तुम्ही डिस्कनेक्ट झाल्यास, पर्यवेक्षकांना तुमचा रोल नंबर पुन्हा सुरू करण्यास सांगा.",
    "एकदा सबमिट केल्यानंतर, कोणत्याही परिस्थितीत उत्तरे बदलता येत नाहीत.",
    "निर्धारित सुरू होण्याच्या वेळेपूर्वी परीक्षा उघडणार नाही, तुम्ही आधी लॉगिन केले असले तरीही.",
  ]
}
