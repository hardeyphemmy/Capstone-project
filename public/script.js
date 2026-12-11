console.log("JavaScript is connected");

const bookButtons = document.querySelectorAll(".book-btn");

console.log("Button found", bookButtons.length);

bookButtons.forEach(function(button) {
    button.addEventListener("click",  function() {
        alert("Your booking request has been received!");
    });
});